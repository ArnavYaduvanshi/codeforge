// Unit tests for the file-tree helpers. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  collectFiles,
  findFilePath,
  findFolder,
  getFileByPath,
  getFileName,
  joinPath,
  pickStartScript,
  splitFileName,
  updateFileContentByPath,
} from "../features/playground/libs/index.ts";
import { transformToWebContainerFormat } from "../features/webcontainers/libs/transformer.ts";

const tree = () => ({
  folderName: "root",
  items: [
    { filename: "index", fileExtension: "js", content: "root index" },
    { filename: "package", fileExtension: "json", content: JSON.stringify({ scripts: { start: "node index.js", dev: "vite" } }) },
    {
      folderName: "src",
      items: [
        { filename: "index", fileExtension: "js", content: "src index" },
        { folderName: "lib", items: [{ filename: "util", fileExtension: "ts", content: "u" }] },
      ],
    },
    { filename: "Dockerfile", fileExtension: "", content: "FROM node" },
  ],
});

test("getFileName handles files without an extension", () => {
  assert.equal(getFileName({ filename: "index", fileExtension: "js" }), "index.js");
  assert.equal(getFileName({ filename: "Dockerfile", fileExtension: "" }), "Dockerfile");
});

test("joinPath normalises slashes", () => {
  assert.equal(joinPath("", "a", "b.js"), "a/b.js");
  assert.equal(joinPath("/a/", "/b/"), "a/b");
});

test("splitFileName keeps dots in the base name", () => {
  assert.deepEqual(splitFileName("App.test.tsx"), { filename: "App.test", fileExtension: "tsx" });
  assert.deepEqual(splitFileName(".env"), { filename: ".env", fileExtension: "" });
});

test("findFolder and getFileByPath walk by path", () => {
  const t = tree();
  assert.equal(findFolder(t, "src/lib")?.folderName, "lib");
  assert.equal(findFolder(t, "nope"), null);
  assert.equal(getFileByPath(t, "src/index.js")?.content, "src index");
  assert.equal(getFileByPath(t, "index.js")?.content, "root index");
});

test("updateFileContentByPath changes only the file at that path (same-name bug)", () => {
  const t = tree();
  const next = updateFileContentByPath(t, "src/index.js", "changed");
  assert.equal(getFileByPath(next, "src/index.js")?.content, "changed");
  assert.equal(getFileByPath(next, "index.js")?.content, "root index");
  // the input tree is not mutated
  assert.equal(getFileByPath(t, "src/index.js")?.content, "src index");
});

test("findFilePath prefers object identity over the first name match", () => {
  const t = tree();
  const nested = getFileByPath(t, "src/index.js")!;
  assert.equal(findFilePath(nested, t), "src/index.js");
});

test("collectFiles lists every file with its full path", () => {
  const paths = collectFiles(tree()).map((f) => f.path);
  assert.deepEqual(paths.sort(), ["Dockerfile", "index.js", "package.json", "src/index.js", "src/lib/util.ts"]);
});

test("pickStartScript prefers dev, then start, then serve", () => {
  assert.equal(pickStartScript(tree()), "dev");
  const vue = { folderName: "r", items: [{ filename: "package", fileExtension: "json", content: '{"scripts":{"serve":"x","build":"y"}}' }] };
  assert.equal(pickStartScript(vue), "serve");
  assert.equal(pickStartScript({ folderName: "r", items: [] }), null);
});

test("transformToWebContainerFormat produces the mount shape", () => {
  const fs = transformToWebContainerFormat(tree());
  assert.deepEqual(fs["index.js"], { file: { contents: "root index" } });
  assert.ok("directory" in fs.src);
  const src = (fs.src as { directory: Record<string, unknown> }).directory;
  assert.deepEqual(src["index.js"], { file: { contents: "src index" } });
  assert.ok("Dockerfile" in fs);
});
