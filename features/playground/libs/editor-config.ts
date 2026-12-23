import type { Monaco } from "@monaco-editor/react";
import type { editor } from "monaco-editor";

const LANGUAGE_BY_EXT: Record<string, string> = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  json: "json", html: "html", htm: "html", css: "css", scss: "scss", less: "less",
  md: "markdown", mdx: "markdown", py: "python", java: "java", go: "go", rs: "rust",
  php: "php", rb: "ruby", sh: "shell", bash: "shell", yml: "yaml", yaml: "yaml",
  xml: "xml", svg: "xml", sql: "sql", c: "c", h: "c", cpp: "cpp", cs: "csharp",
  vue: "html", svelte: "html", toml: "ini", env: "ini", graphql: "graphql", gql: "graphql",
};

export function getEditorLanguage(fileExtension: string, filename = ""): string {
  if (filename.toLowerCase() === "dockerfile") return "dockerfile";
  return LANGUAGE_BY_EXT[fileExtension.toLowerCase()] ?? "plaintext";
}

export const defaultEditorOptions: editor.IStandaloneEditorConstructionOptions = {
  fontSize: 14,
  fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, Menlo, Consolas, monospace",
  fontLigatures: true,
  minimap: { enabled: true, scale: 1 },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 2,
  wordWrap: "on",
  smoothScrolling: true,
  cursorBlinking: "smooth",
  cursorSmoothCaretAnimation: "on",
  renderWhitespace: "selection",
  bracketPairColorization: { enabled: true },
  guides: { bracketPairs: true, indentation: true },
  formatOnPaste: true,
  padding: { top: 12, bottom: 12 },
  // Ghost-text AI suggestions are rendered through Monaco's inline completions.
  inlineSuggest: { enabled: true, mode: "prefix" },
  quickSuggestions: { other: true, comments: false, strings: false },
  suggestOnTriggerCharacters: true,
  stickyScroll: { enabled: true },
};

/**
 * One-time Monaco setup. The project's node_modules live in the WebContainer,
 * not in Monaco's TypeScript worker, so semantic checks would flag every
 * import as missing. Keep syntax checks only, and enable JSX.
 */
export function configureMonaco(monaco: Monaco) {
  type TsDefaults = {
    setDiagnosticsOptions(o: Record<string, unknown>): void;
    setCompilerOptions(o: Record<string, unknown>): void;
  };
  type TsNamespace = { typescriptDefaults?: TsDefaults; javascriptDefaults?: TsDefaults };
  const m = monaco as unknown as { typescript?: TsNamespace; languages: { typescript?: TsNamespace } };
  const ts = m.typescript?.typescriptDefaults ? m.typescript : m.languages.typescript;
  if (!ts?.typescriptDefaults) return;

  const compilerOptions = {
    target: 99, // ESNext
    module: 99, // ESNext
    moduleResolution: 2, // Node
    jsx: 4, // react-jsx
    allowJs: true,
    allowNonTsExtensions: true,
    esModuleInterop: true,
    skipLibCheck: true,
  };
  for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
    defaults?.setCompilerOptions(compilerOptions);
    defaults?.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
  }
}
