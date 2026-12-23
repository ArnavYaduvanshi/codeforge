// Builds the prompt for inline code suggestions. Pure functions, so they can
// be unit tested without a model.

const EXT_LANGUAGE: Record<string, string> = {
  js: "JavaScript", jsx: "JavaScript (React)", mjs: "JavaScript", cjs: "JavaScript",
  ts: "TypeScript", tsx: "TypeScript (React)", mts: "TypeScript",
  py: "Python", java: "Java", go: "Go", rs: "Rust", rb: "Ruby", php: "PHP",
  c: "C", h: "C", cpp: "C++", cs: "C#", kt: "Kotlin", swift: "Swift",
  html: "HTML", css: "CSS", scss: "SCSS", vue: "Vue", svelte: "Svelte",
  json: "JSON", md: "Markdown", sql: "SQL", sh: "Shell", yml: "YAML", yaml: "YAML",
};

export function detectLanguage(fileName: string | undefined, content: string): string {
  const ext = fileName?.split(".").pop()?.toLowerCase();
  if (ext && EXT_LANGUAGE[ext]) return EXT_LANGUAGE[ext];
  // Content fallback, only when there is no usable extension.
  if (/\binterface\s+\w+|:\s*(string|number|boolean)\b/.test(content)) return "TypeScript";
  if (/^\s*def\s+\w+\(|^\s*import\s+\w+\s*$/m.test(content)) return "Python";
  return "JavaScript";
}

export function detectFramework(content: string, fileName?: string): string {
  if (fileName?.endsWith(".vue") || /from\s+['"]vue['"]/.test(content)) return "Vue";
  if (/@angular\/core/.test(content)) return "Angular";
  if (/from\s+['"]next\//.test(content)) return "Next.js";
  if (/from\s+['"]react['"]|useState|useEffect|<\w+[^>]*\/>/.test(content)) return "React";
  if (/from\s+['"]hono['"]/.test(content)) return "Hono";
  if (/require\(['"]express['"]\)|from\s+['"]express['"]/.test(content)) return "Express";
  return "None";
}

export interface CursorContext {
  language: string;
  framework: string;
  before: string;
  currentLine: string;
  after: string;
  isInFunction: boolean;
  isInClass: boolean;
  isAfterComment: boolean;
  incompletePatterns: string[];
}

export function analyzeCursor(
  content: string,
  line: number, // 0-based
  column: number, // 0-based
  fileName?: string,
  window = 10
): CursorContext {
  const lines = content.split("\n");
  const safeLine = Math.max(0, Math.min(line, lines.length - 1));
  const current = lines[safeLine] ?? "";
  const col = Math.max(0, Math.min(column, current.length));

  const beforeLines = lines.slice(Math.max(0, safeLine - window), safeLine);
  const afterLines = lines.slice(safeLine + 1, safeLine + 1 + window);
  const textBefore = lines.slice(0, safeLine).join("\n") + "\n" + current.slice(0, col);

  const prefix = current.slice(0, col);
  const incompletePatterns: string[] = [];
  if (/\b(if|while|for)\s*\($/.test(prefix.trim())) incompletePatterns.push("conditional");
  if (/\bfunction\s+\w*\s*\($/.test(prefix.trim())) incompletePatterns.push("function-signature");
  if (/[{[(]\s*$/.test(prefix)) incompletePatterns.push("open-bracket");
  if (/=\s*$/.test(prefix)) incompletePatterns.push("assignment");
  if (/\.\s*$/.test(prefix)) incompletePatterns.push("member-access");
  if (/^\s*$/.test(prefix) && safeLine > 0 && /[{:]\s*$/.test(lines[safeLine - 1] ?? "")) {
    incompletePatterns.push("block-body");
  }

  return {
    language: detectLanguage(fileName, content),
    framework: detectFramework(content, fileName),
    before: beforeLines.join("\n"),
    currentLine: current,
    after: afterLines.join("\n"),
    isInFunction: /(function\s+\w*\s*\(|=>\s*\{|\)\s*\{)[^}]*$/.test(textBefore.slice(-2000)),
    isInClass: /\bclass\s+\w+[^{]*\{[^}]*$/.test(textBefore.slice(-4000)),
    isAfterComment: /\/\/.*$|#.*$|\/\*[^*]*$/.test(lines[safeLine - 1] ?? ""),
    incompletePatterns,
  };
}

export const CURSOR = "|CURSOR|";

export function buildSuggestionPrompt(ctx: CursorContext, column: number) {
  const col = Math.max(0, Math.min(column, ctx.currentLine.length));
  const marked = ctx.currentLine.slice(0, col) + CURSOR + ctx.currentLine.slice(col);
  return `You are an expert ${ctx.language} code completion engine.
Complete the code at the ${CURSOR} marker.

Language: ${ctx.language}
Framework: ${ctx.framework}
Context: ${[
    ctx.isInFunction && "inside a function",
    ctx.isInClass && "inside a class",
    ctx.isAfterComment && "the previous line is a comment describing what to write",
    ...ctx.incompletePatterns.map((p) => `incomplete ${p}`),
  ]
    .filter(Boolean)
    .join(", ") || "top level"}

Code:
${ctx.before}
${marked}
${ctx.after}

Rules:
- Output ONLY the code to insert at ${CURSOR}. No explanations, no markdown fences.
- Do not repeat code that is already before the cursor.
- Keep it short: finish the current statement or block (at most ~10 lines).
- Match the existing indentation and style.`;
}

/** Strips markdown fences, a repeated prefix, and the cursor marker from a model reply. */
export function cleanSuggestion(raw: string, currentLinePrefix: string): string {
  let text = raw.replace(/\r/g, "");
  const fence = text.match(/```[\w+-]*\n?([\s\S]*?)```/);
  if (fence) text = fence[1];
  text = text.replace(/^```[\w+-]*\n?/, "").replace(/```\s*$/, "");
  text = text.split(CURSOR).join("");
  const trimmedPrefix = currentLinePrefix.trimStart();
  if (trimmedPrefix && text.startsWith(trimmedPrefix)) text = text.slice(trimmedPrefix.length);
  return text.replace(/\s+$/, "");
}
