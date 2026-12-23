"use client";

import { create } from "zustand";
import { toast } from "sonner";

import type { OpenFile, TemplateFile, TemplateFolder } from "../types";
import {
  cloneTree,
  findFolder,
  getFileName,
  getFilePath,
  isFile,
  isFolder,
  joinPath,
  nameExists,
} from "../libs";

/** The container operations the explorer needs, so tree and container stay in step. */
export interface ContainerFs {
  writeFileSync: (path: string, content: string) => Promise<void>;
  mkdir: (path: string) => Promise<void>;
  removePath: (path: string) => Promise<void>;
  renamePath: (from: string, to: string) => Promise<void>;
}

type SaveTree = (data: TemplateFolder) => Promise<void>;

interface FileExplorerState {
  playgroundId: string;
  templateData: TemplateFolder | null;
  openFiles: OpenFile[];
  activeFileId: string | null;

  setPlaygroundId: (id: string) => void;
  setTemplateData: (data: TemplateFolder | null) => void;
  reset: () => void;

  openFile: (file: TemplateFile, path: string) => void;
  setActiveFileId: (id: string | null) => void;
  closeFile: (id: string) => void;
  closeAllFiles: () => void;
  updateFileContent: (id: string, content: string) => void;
  /** Marks open files as saved with the content that was persisted. */
  markSaved: (saved: Record<string, string>) => void;

  handleAddFile: (file: TemplateFile, parentPath: string, fs: ContainerFs, save: SaveTree) => Promise<void>;
  handleAddFolder: (folder: TemplateFolder, parentPath: string, fs: ContainerFs, save: SaveTree) => Promise<void>;
  handleDeleteFile: (file: TemplateFile, parentPath: string, fs: ContainerFs, save: SaveTree) => Promise<void>;
  handleDeleteFolder: (folder: TemplateFolder, parentPath: string, fs: ContainerFs, save: SaveTree) => Promise<void>;
  handleRenameFile: (
    file: TemplateFile,
    newFilename: string,
    newExtension: string,
    parentPath: string,
    fs: ContainerFs,
    save: SaveTree
  ) => Promise<void>;
  handleRenameFolder: (
    folder: TemplateFolder,
    newFolderName: string,
    parentPath: string,
    fs: ContainerFs,
    save: SaveTree
  ) => Promise<void>;
}

const isUnder = (id: string, path: string) => id === path || id.startsWith(path + "/");

/** Runs a container operation without letting its failure undo the tree change. */
async function syncContainer(label: string, op: () => Promise<void>) {
  try {
    await op();
  } catch (err) {
    console.warn(`Container sync failed (${label}):`, err);
  }
}

export const useFileExplorer = create<FileExplorerState>((set, get) => ({
  playgroundId: "",
  templateData: null,
  openFiles: [],
  activeFileId: null,

  setPlaygroundId: (id) => set({ playgroundId: id }),
  setTemplateData: (data) => set({ templateData: data }),
  reset: () => set({ templateData: null, openFiles: [], activeFileId: null }),

  openFile: (file, path) => {
    const existing = get().openFiles.find((f) => f.id === path);
    if (existing) {
      set({ activeFileId: path });
      return;
    }
    const open: OpenFile = {
      ...file,
      id: path,
      content: file.content ?? "",
      originalContent: file.content ?? "",
      hasUnsavedChanges: false,
    };
    set((s) => ({ openFiles: [...s.openFiles, open], activeFileId: path }));
  },

  setActiveFileId: (id) => set({ activeFileId: id }),

  closeFile: (id) => {
    const { openFiles, activeFileId } = get();
    const index = openFiles.findIndex((f) => f.id === id);
    if (index === -1) return;
    const remaining = openFiles.filter((f) => f.id !== id);
    let nextActive = activeFileId;
    if (activeFileId === id) {
      // Activate the neighbour tab, like VS Code does.
      nextActive = remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
    }
    set({ openFiles: remaining, activeFileId: nextActive });
  },

  closeAllFiles: () => set({ openFiles: [], activeFileId: null }),

  updateFileContent: (id, content) =>
    set((s) => ({
      openFiles: s.openFiles.map((f) =>
        f.id === id ? { ...f, content, hasUnsavedChanges: content !== f.originalContent } : f
      ),
    })),

  markSaved: (saved) =>
    set((s) => ({
      openFiles: s.openFiles.map((f) =>
        f.id in saved
          ? {
              ...f,
              originalContent: saved[f.id],
              // Still dirty if the user typed again while the save was in flight.
              hasUnsavedChanges: f.content !== saved[f.id],
            }
          : f
      ),
    })),

  handleAddFile: async (newFile, parentPath, fs, save) => {
    const { templateData } = get();
    if (!templateData) return;

    const next = cloneTree(templateData);
    const folder = findFolder(next, parentPath);
    if (!folder) return void toast.error("Folder not found");
    const name = getFileName(newFile);
    if (nameExists(folder, name)) return void toast.error(`"${name}" already exists here`);

    folder.items.push(newFile);
    set({ templateData: next });
    const path = getFilePath(newFile, parentPath);
    try {
      await save(next);
      await syncContainer("write", () => fs.writeFileSync(path, newFile.content ?? ""));
      get().openFile(newFile, path);
      toast.success(`Created ${name}`);
    } catch (error) {
      console.error("Error adding file:", error);
      toast.error("Failed to create file");
    }
  },

  handleAddFolder: async (newFolder, parentPath, fs, save) => {
    const { templateData } = get();
    if (!templateData) return;

    const next = cloneTree(templateData);
    const folder = findFolder(next, parentPath);
    if (!folder) return void toast.error("Folder not found");
    if (nameExists(folder, newFolder.folderName)) {
      return void toast.error(`"${newFolder.folderName}" already exists here`);
    }

    folder.items.push(newFolder);
    set({ templateData: next });
    try {
      await save(next);
      await syncContainer("mkdir", () => fs.mkdir(joinPath(parentPath, newFolder.folderName)));
      toast.success(`Created folder ${newFolder.folderName}`);
    } catch (error) {
      console.error("Error adding folder:", error);
      toast.error("Failed to create folder");
    }
  },

  handleDeleteFile: async (file, parentPath, fs, save) => {
    const { templateData } = get();
    if (!templateData) return;

    const name = getFileName(file);
    const path = joinPath(parentPath, name);
    const next = cloneTree(templateData);
    const folder = findFolder(next, parentPath);
    if (!folder) return;
    folder.items = folder.items.filter((i) => !(isFile(i) && getFileName(i) === name));

    get().closeFile(path);
    set({ templateData: next });
    try {
      await save(next);
      await syncContainer("rm", () => fs.removePath(path));
      toast.success(`Deleted ${name}`);
    } catch (error) {
      console.error("Error deleting file:", error);
      toast.error("Failed to delete file");
    }
  },

  handleDeleteFolder: async (folderToDelete, parentPath, fs, save) => {
    const { templateData, openFiles, activeFileId } = get();
    if (!templateData) return;

    const path = joinPath(parentPath, folderToDelete.folderName);
    const next = cloneTree(templateData);
    const parent = findFolder(next, parentPath);
    if (!parent) return;
    parent.items = parent.items.filter(
      (i) => !(isFolder(i) && i.folderName === folderToDelete.folderName)
    );

    const remaining = openFiles.filter((f) => !isUnder(f.id, path));
    set({
      templateData: next,
      openFiles: remaining,
      activeFileId:
        activeFileId && isUnder(activeFileId, path) ? (remaining.at(-1)?.id ?? null) : activeFileId,
    });
    try {
      await save(next);
      await syncContainer("rm -r", () => fs.removePath(path));
      toast.success(`Deleted folder ${folderToDelete.folderName}`);
    } catch (error) {
      console.error("Error deleting folder:", error);
      toast.error("Failed to delete folder");
    }
  },

  handleRenameFile: async (file, newFilename, newExtension, parentPath, fs, save) => {
    const { templateData, openFiles, activeFileId } = get();
    if (!templateData) return;

    const oldName = getFileName(file);
    const newName = getFileName({ filename: newFilename, fileExtension: newExtension });
    if (oldName === newName) return;
    const oldPath = joinPath(parentPath, oldName);
    const newPath = joinPath(parentPath, newName);

    const next = cloneTree(templateData);
    const folder = findFolder(next, parentPath);
    if (!folder) return;
    if (nameExists(folder, newName)) return void toast.error(`"${newName}" already exists here`);
    const target = folder.items.find((i) => isFile(i) && getFileName(i) === oldName) as
      | TemplateFile
      | undefined;
    if (!target) return;
    target.filename = newFilename;
    target.fileExtension = newExtension;

    set({
      templateData: next,
      openFiles: openFiles.map((f) =>
        f.id === oldPath ? { ...f, id: newPath, filename: newFilename, fileExtension: newExtension } : f
      ),
      activeFileId: activeFileId === oldPath ? newPath : activeFileId,
    });
    try {
      await save(next);
      await syncContainer("rename", () => fs.renamePath(oldPath, newPath));
      toast.success(`Renamed to ${newName}`);
    } catch (error) {
      console.error("Error renaming file:", error);
      toast.error("Failed to rename file");
    }
  },

  handleRenameFolder: async (folderToRename, newFolderName, parentPath, fs, save) => {
    const { templateData, openFiles, activeFileId } = get();
    if (!templateData || folderToRename.folderName === newFolderName) return;

    const oldPath = joinPath(parentPath, folderToRename.folderName);
    const newPath = joinPath(parentPath, newFolderName);

    const next = cloneTree(templateData);
    const parent = findFolder(next, parentPath);
    if (!parent) return;
    if (nameExists(parent, newFolderName)) return void toast.error(`"${newFolderName}" already exists here`);
    const target = parent.items.find(
      (i) => isFolder(i) && i.folderName === folderToRename.folderName
    ) as TemplateFolder | undefined;
    if (!target) return;
    target.folderName = newFolderName;

    const remap = (id: string) => (isUnder(id, oldPath) ? newPath + id.slice(oldPath.length) : id);
    set({
      templateData: next,
      openFiles: openFiles.map((f) => ({ ...f, id: remap(f.id) })),
      activeFileId: activeFileId ? remap(activeFileId) : null,
    });
    try {
      await save(next);
      await syncContainer("rename dir", () => fs.renamePath(oldPath, newPath));
      toast.success(`Renamed folder to ${newFolderName}`);
    } catch (error) {
      console.error("Error renaming folder:", error);
      toast.error("Failed to rename folder");
    }
  },
}));
