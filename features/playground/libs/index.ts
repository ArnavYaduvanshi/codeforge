// Pure helpers for the recursive file tree. Everything here works on paths
// ("src/components/App.tsx"), never on bare file names, so two files called
// index.js in different folders are always told apart.
import type { TemplateFile, TemplateFolder, TemplateItem } from "../types";

export const isFolder = (item: TemplateItem): item is TemplateFolder => "folderName" in item;
export const isFile = (item: TemplateItem): item is TemplateFile => "filename" in item;

/** "index" + "js" -> "index.js"; a file with no extension keeps its bare name. */
export const getFileName = (file: Pick<TemplateFile, "filename" | "fileExtension">) =>
  file.fileExtension ? `${file.filename}.${file.fileExtension}` : file.filename;

export const joinPath = (...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join("/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");

/** Full path of a file given the path of the folder it lives in. */
export const getFilePath = (file: TemplateFile, parentPath: string) =>
  joinPath(parentPath, getFileName(file));

/** Splits "a/b/c.ts" into { parentPath: "a/b", name: "c.ts" }. */
export const splitPath = (p: string) => {
  const idx = p.lastIndexOf("/");
  return idx === -1
    ? { parentPath: "", name: p }
    : { parentPath: p.slice(0, idx), name: p.slice(idx + 1) };
};

/** Splits "App.test.tsx" into { filename: "App.test", fileExtension: "tsx" }. */
export const splitFileName = (name: string) => {
  const idx = name.lastIndexOf(".");
  if (idx <= 0) return { filename: name, fileExtension: "" };
  return { filename: name.slice(0, idx), fileExtension: name.slice(idx + 1) };
};

export const cloneTree = <T>(tree: T): T => structuredClone(tree);

/** Walks folder names from the root; returns null if any segment is missing. */
export function findFolder(root: TemplateFolder, folderPath: string): TemplateFolder | null {
  let current: TemplateFolder = root;
  for (const part of folderPath.split("/").filter(Boolean)) {
    const next = current.items.find((i) => isFolder(i) && i.folderName === part);
    if (!next) return null;
    current = next as TemplateFolder;
  }
  return current;
}

export function getFileByPath(root: TemplateFolder, filePath: string): TemplateFile | null {
  const { parentPath, name } = splitPath(filePath);
  const folder = findFolder(root, parentPath);
  if (!folder) return null;
  return (folder.items.find((i) => isFile(i) && getFileName(i) === name) as TemplateFile) ?? null;
}

/** Returns a new tree in which only the file at `filePath` has new content. */
export function updateFileContentByPath(
  root: TemplateFolder,
  filePath: string,
  content: string
): TemplateFolder {
  const next = cloneTree(root);
  const file = getFileByPath(next, filePath);
  if (file) file.content = content;
  return next;
}

/** Every file in the tree with its full path, depth first. */
export function collectFiles(
  folder: TemplateFolder,
  parentPath = ""
): { path: string; file: TemplateFile }[] {
  const out: { path: string; file: TemplateFile }[] = [];
  for (const item of folder.items) {
    if (isFolder(item)) out.push(...collectFiles(item, joinPath(parentPath, item.folderName)));
    else out.push({ path: getFilePath(item, parentPath), file: item });
  }
  return out;
}

export const nameExists = (folder: TemplateFolder, name: string) =>
  folder.items.some((i) => (isFolder(i) ? i.folderName : getFileName(i)) === name);

/**
 * Returns the path of a file found by object identity, falling back to the
 * first name match. Prefer passing explicit paths; this exists for callers
 * that only hold the file object.
 */
export function findFilePath(
  file: TemplateFile,
  folder: TemplateFolder,
  pathSoFar = ""
): string | null {
  let fallback: string | null = null;
  const walk = (f: TemplateFolder, p: string): string | null => {
    for (const item of f.items) {
      if (isFolder(item)) {
        const res = walk(item, joinPath(p, item.folderName));
        if (res) return res;
      } else if (item === file) {
        return getFilePath(item, p);
      } else if (
        fallback === null &&
        item.filename === file.filename &&
        item.fileExtension === file.fileExtension
      ) {
        fallback = getFilePath(item, p);
      }
    }
    return null;
  };
  return walk(folder, pathSoFar) ?? fallback;
}

/**
 * Picks the npm script that starts a dev server. Starters differ: Next and
 * Hono use `dev`, CRA and Angular `start`, Vue CLI `serve`.
 */
export function pickStartScript(tree: TemplateFolder): string | null {
  const pkg = getFileByPath(tree, "package.json");
  if (!pkg) return null;
  try {
    const scripts: Record<string, string> = JSON.parse(pkg.content).scripts ?? {};
    for (const name of ["dev", "start", "serve"]) if (scripts[name]) return name;
    return Object.keys(scripts)[0] ?? null;
  } catch {
    return null;
  }
}
