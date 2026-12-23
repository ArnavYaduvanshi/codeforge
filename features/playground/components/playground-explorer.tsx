"use client";

import * as React from "react";
import {
  ChevronRight,
  Edit3,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { TemplateFile, TemplateFolder, TemplateItem } from "../types";
import { getFileName, isFolder, joinPath } from "../libs";
import { DeleteDialog } from "./dialogs/delete-dialog";
import NewFileDialog from "./dialogs/new-file-dialog";
import NewFolderDialog from "./dialogs/new-folder-dialog";
import RenameFileDialog from "./dialogs/rename-file-dialog";
import RenameFolderDialog from "./dialogs/rename-folder-dialog";

/** Every callback receives the parent folder's path, so files are identified by full path. */
export interface ExplorerHandlers {
  onFileSelect?: (file: TemplateFile, path: string) => void;
  onAddFile?: (file: TemplateFile, parentPath: string) => void;
  onAddFolder?: (folder: TemplateFolder, parentPath: string) => void;
  onDeleteFile?: (file: TemplateFile, parentPath: string) => void;
  onDeleteFolder?: (folder: TemplateFolder, parentPath: string) => void;
  onRenameFile?: (file: TemplateFile, newFilename: string, newExtension: string, parentPath: string) => void;
  onRenameFolder?: (folder: TemplateFolder, newFolderName: string, parentPath: string) => void;
}

interface TemplateFileTreeProps extends ExplorerHandlers {
  data: TemplateFolder;
  /** Full path of the active file, e.g. "src/App.tsx". */
  selectedPath?: string | null;
  /** Paths with unsaved edits, shown with a dot. */
  dirtyPaths?: Set<string>;
  title?: string;
}

const sortItems = (items: TemplateItem[]) =>
  [...items].sort((a, b) => {
    const af = isFolder(a), bf = isFolder(b);
    if (af !== bf) return af ? -1 : 1;
    const an = af ? (a as TemplateFolder).folderName : getFileName(a as TemplateFile);
    const bn = bf ? (b as TemplateFolder).folderName : getFileName(b as TemplateFile);
    return an.localeCompare(bn);
  });

export function TemplateFileTree({
  data,
  selectedPath,
  dirtyPaths,
  title = "Explorer",
  ...handlers
}: TemplateFileTreeProps) {
  const [newFileOpen, setNewFileOpen] = React.useState(false);
  const [newFolderOpen, setNewFolderOpen] = React.useState(false);

  return (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{title}</SidebarGroupLabel>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SidebarGroupAction title="New file or folder" />}>
              <Plus className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setNewFileOpen(true)}>
                <FilePlus className="mr-2 h-4 w-4" /> New File
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setNewFolderOpen(true)}>
                <FolderPlus className="mr-2 h-4 w-4" /> New Folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <SidebarGroupContent>
            <SidebarMenu>
              {sortItems(data.items).map((child) => (
                <TemplateNode
                  key={isFolder(child) ? `d:${child.folderName}` : `f:${getFileName(child)}`}
                  item={child}
                  level={0}
                  parentPath=""
                  selectedPath={selectedPath}
                  dirtyPaths={dirtyPaths}
                  {...handlers}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />

      <NewFileDialog
        isOpen={newFileOpen}
        onClose={() => setNewFileOpen(false)}
        onCreateFile={(filename, extension) => {
          handlers.onAddFile?.({ filename, fileExtension: extension, content: "" }, "");
          setNewFileOpen(false);
        }}
      />
      <NewFolderDialog
        isOpen={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        onCreateFolder={(folderName) => {
          handlers.onAddFolder?.({ folderName, items: [] }, "");
          setNewFolderOpen(false);
        }}
      />
    </Sidebar>
  );
}

interface TemplateNodeProps extends ExplorerHandlers {
  item: TemplateItem;
  level: number;
  parentPath: string;
  selectedPath?: string | null;
  dirtyPaths?: Set<string>;
}

function ItemMenu({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="More actions"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-0 transition-opacity hover:bg-sidebar-accent group-hover/item:opacity-100 data-[popup-open]:opacity-100"
          />
        }
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function TemplateNode({ item, level, parentPath, selectedPath, dirtyPaths, ...handlers }: TemplateNodeProps) {
  const [newFileOpen, setNewFileOpen] = React.useState(false);
  const [newFolderOpen, setNewFolderOpen] = React.useState(false);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [isOpen, setIsOpen] = React.useState(level < 1);

  if (!isFolder(item)) {
    const file = item;
    const name = getFileName(file);
    const path = joinPath(parentPath, name);
    const selected = selectedPath === path;

    return (
      <SidebarMenuItem>
        <div className="group/item flex items-center">
          <SidebarMenuButton
            isActive={selected}
            onClick={() => handlers.onFileSelect?.(file, path)}
            className="flex-1"
            title={path}
          >
            <File className="h-4 w-4 shrink-0" />
            <span className="truncate">{name}</span>
            {dirtyPaths?.has(path) && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-primary" />}
          </SidebarMenuButton>
          <ItemMenu>
            <DropdownMenuItem onClick={() => setRenameOpen(true)}>
              <Edit3 className="mr-2 h-4 w-4" /> Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive">
              <Trash2 className="mr-2 h-4 w-4" /> Delete
            </DropdownMenuItem>
          </ItemMenu>
        </div>

        {renameOpen && <RenameFileDialog
          isOpen={renameOpen}
          onClose={() => setRenameOpen(false)}
          onRename={(newFilename, newExtension) => {
            handlers.onRenameFile?.(file, newFilename, newExtension, parentPath);
            setRenameOpen(false);
          }}
          currentFilename={file.filename}
          currentExtension={file.fileExtension}
        />}
        <DeleteDialog
          isOpen={deleteOpen}
          setIsOpen={setDeleteOpen}
          onConfirm={() => {
            handlers.onDeleteFile?.(file, parentPath);
            setDeleteOpen(false);
          }}
          title="Delete File"
          description={`Are you sure you want to delete "${path}"? This action cannot be undone.`}
          itemName={name}
        />
      </SidebarMenuItem>
    );
  }

  const folder = item;
  const path = joinPath(parentPath, folder.folderName);

  return (
    <SidebarMenuItem>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <div className="group/item flex items-center">
          <CollapsibleTrigger render={<SidebarMenuButton className="flex-1" title={path} />}>
            <ChevronRight className={cn("h-4 w-4 shrink-0 transition-transform", isOpen && "rotate-90")} />
            {isOpen ? <FolderOpen className="h-4 w-4 shrink-0" /> : <Folder className="h-4 w-4 shrink-0" />}
            <span className="truncate">{folder.folderName}</span>
          </CollapsibleTrigger>
          <ItemMenu>
            <DropdownMenuItem onClick={() => setNewFileOpen(true)}>
              <FilePlus className="mr-2 h-4 w-4" /> New File
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setNewFolderOpen(true)}>
              <FolderPlus className="mr-2 h-4 w-4" /> New Folder
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setRenameOpen(true)}>
              <Edit3 className="mr-2 h-4 w-4" /> Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive">
              <Trash2 className="mr-2 h-4 w-4" /> Delete
            </DropdownMenuItem>
          </ItemMenu>
        </div>

        <CollapsibleContent>
          <SidebarMenuSub className="mr-0 pr-0">
            {sortItems(folder.items).map((child) => (
              <TemplateNode
                key={isFolder(child) ? `d:${child.folderName}` : `f:${getFileName(child)}`}
                item={child}
                level={level + 1}
                parentPath={path}
                selectedPath={selectedPath}
                dirtyPaths={dirtyPaths}
                {...handlers}
              />
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>

      <NewFileDialog
        isOpen={newFileOpen}
        onClose={() => setNewFileOpen(false)}
        onCreateFile={(filename, extension) => {
          handlers.onAddFile?.({ filename, fileExtension: extension, content: "" }, path);
          setNewFileOpen(false);
          setIsOpen(true);
        }}
      />
      <NewFolderDialog
        isOpen={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        onCreateFolder={(folderName) => {
          handlers.onAddFolder?.({ folderName, items: [] }, path);
          setNewFolderOpen(false);
          setIsOpen(true);
        }}
      />
      {renameOpen && <RenameFolderDialog
        isOpen={renameOpen}
        onClose={() => setRenameOpen(false)}
        onRename={(newName) => {
          handlers.onRenameFolder?.(folder, newName, parentPath);
          setRenameOpen(false);
        }}
        currentFolderName={folder.folderName}
      />}
      <DeleteDialog
        isOpen={deleteOpen}
        setIsOpen={setDeleteOpen}
        onConfirm={() => {
          handlers.onDeleteFolder?.(folder, parentPath);
          setDeleteOpen(false);
        }}
        title="Delete Folder"
        description={`Are you sure you want to delete "${path}" and all its contents? This action cannot be undone.`}
        itemName={folder.folderName}
      />
    </SidebarMenuItem>
  );
}
