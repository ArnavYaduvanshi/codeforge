// Adapter: converts our recursive TemplateFolder tree into the FileSystemTree
// shape that WebContainer.mount() expects:
//   { "index.js": { file: { contents } }, "src": { directory: { ... } } }
import type { FileSystemTree } from "@webcontainer/api";

import type { TemplateFolder } from "@/features/playground/types";

// Self-contained (type-only imports) so it can be unit tested directly in Node.

export function transformToWebContainerFormat(folder: TemplateFolder): FileSystemTree {
  const tree: FileSystemTree = {};
  for (const item of folder.items) {
    if ("folderName" in item) {
      tree[item.folderName] = { directory: transformToWebContainerFormat(item) };
    } else {
      const name = item.fileExtension ? `${item.filename}.${item.fileExtension}` : item.filename;
      tree[name] = { file: { contents: item.content ?? "" } };
    }
  }
  return tree;
}
