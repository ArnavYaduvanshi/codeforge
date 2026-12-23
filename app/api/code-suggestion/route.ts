import { NextRequest } from "next/server";

import { auth } from "@/auth";
import { OllamaError, OLLAMA_SUGGESTION_MODEL, generate } from "@/lib/ai/ollama";
import { rateLimit, tooManyRequests } from "@/lib/ai/rate-limit";
import { analyzeCursor, buildSuggestionPrompt, cleanSuggestion } from "@/lib/ai/suggestion-context";

interface SuggestionRequest {
  fileContent: string;
  cursorLine: number; // 0-based
  cursorColumn: number; // 0-based
  fileName?: string;
  suggestionType?: string;
}

const MAX_FILE_CHARS = 200_000;

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const limited = rateLimit(`suggest:${session.user.id}`, 30, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  let body: SuggestionRequest;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { fileContent, cursorLine, cursorColumn, fileName } = body;
  if (typeof fileContent !== "string" || !Number.isInteger(cursorLine) || !Number.isInteger(cursorColumn)) {
    return Response.json(
      { error: "fileContent, cursorLine and cursorColumn are required" },
      { status: 400 }
    );
  }
  if (fileContent.length > MAX_FILE_CHARS) {
    return Response.json({ error: "File too large for suggestions" }, { status: 413 });
  }

  const ctx = analyzeCursor(fileContent, cursorLine, cursorColumn, fileName);
  const prompt = buildSuggestionPrompt(ctx, cursorColumn);

  try {
    const raw = await generate({
      prompt,
      model: OLLAMA_SUGGESTION_MODEL,
      options: { temperature: 0.2, top_p: 0.9, num_predict: 600, num_ctx: 8192 },
      timeoutMs: 25_000,
      signal: request.signal, // client cancels stale requests
    });
    const suggestion = cleanSuggestion(raw, ctx.currentLine.slice(0, cursorColumn));
    return Response.json({
      suggestion,
      metadata: { language: ctx.language, framework: ctx.framework, generatedAt: new Date().toISOString() },
    });
  } catch (error) {
    // Errors are returned as errors, never as suggestion text, so Tab can
    // never insert an error message into the user's code.
    const status = error instanceof OllamaError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Suggestion failed";
    return Response.json({ error: message }, { status });
  }
}
