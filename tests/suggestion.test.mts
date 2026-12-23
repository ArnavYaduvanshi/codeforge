import { test } from "node:test";
import assert from "node:assert/strict";

import {
  analyzeCursor,
  buildSuggestionPrompt,
  cleanSuggestion,
  detectLanguage,
} from "../lib/ai/suggestion-context.ts";

test("language comes from the file name, not a content guess", () => {
  assert.equal(detectLanguage("src/app.js", "import os"), "JavaScript");
  assert.equal(detectLanguage("main.py", ""), "Python");
  assert.equal(detectLanguage(undefined, "def foo():\n  pass"), "Python");
});

test("analyzeCursor flags incomplete patterns", () => {
  const ctx = analyzeCursor("function add(a, b) {\n  return a.\n}", 1, 11, "x.ts");
  assert.ok(ctx.incompletePatterns.includes("member-access"));
  assert.ok(ctx.isInFunction);
  assert.equal(ctx.language, "TypeScript");
});

test("prompt contains the cursor marker on the current line", () => {
  const ctx = analyzeCursor("const x = ", 0, 10, "a.js");
  const prompt = buildSuggestionPrompt(ctx, 10);
  assert.match(prompt, /const x = \|CURSOR\|/);
});

test("cleanSuggestion strips fences and a repeated prefix", () => {
  assert.equal(cleanSuggestion("```js\nconst x = 1;\n```", ""), "const x = 1;");
  assert.equal(cleanSuggestion("const x = 42;", "const x = "), "42;");
  assert.equal(cleanSuggestion("a|CURSOR|b", ""), "ab");
});
