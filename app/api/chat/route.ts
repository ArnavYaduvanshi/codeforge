import { NextRequest } from "next/server";

import { auth } from "@/auth";
import { getOwnedPlayground } from "@/features/playground/actions/guards";
import { db } from "@/lib/db";
import { OllamaError, chatStream, generate, type ChatTurn } from "@/lib/ai/ollama";
import { rateLimit, tooManyRequests } from "@/lib/ai/rate-limit";

type ChatMode = "chat" | "review" | "fix" | "optimize";

interface ChatRequest {
  message: string;
  action?: "chat" | "enhance";
  mode?: ChatMode;
  playgroundId?: string;
  /** Previous turns, oldest first. Only the last 10 are used. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** The file open in the editor, if the user chose to share it. */
  context?: { fileName?: string; code?: string; language?: string };
}

const SYSTEM_PROMPT = `You are Codeforge AI, an expert programming assistant inside a browser IDE.
The user's project runs in a WebContainer (Node.js in the browser).
Give concise, correct answers. Use fenced code blocks with a language tag for code.
When you change code, show only the relevant part unless asked for the whole file.`;

const MODE_PROMPTS: Record<ChatMode, string> = {
  chat: "",
  review: "Review the code: point out bugs, risks, and style issues, ordered by importance.",
  fix: "Find the bugs in the code and give corrected code with a one-line explanation per fix.",
  optimize: "Suggest performance and readability improvements, with code.",
};

const MAX_MESSAGE = 8_000;
const MAX_CONTEXT_CODE = 12_000;

async function requireUser() {
  const session = await auth();
  return session?.user?.id ?? null;
}

/** GET /api/chat?playgroundId=... — saved history for one playground. */
export async function GET(request: NextRequest) {
  const userId = await requireUser();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const playgroundId = request.nextUrl.searchParams.get("playgroundId");
  if (!playgroundId) return Response.json({ error: "playgroundId is required" }, { status: 400 });
  const owned = await getOwnedPlayground(playgroundId);
  if (!owned.ok) return Response.json({ error: owned.error }, { status: owned.status });

  const messages = await db.chatMessage.findMany({
    where: { userId, playgroundId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, role: true, content: true, createdAt: true },
  });
  return Response.json({ messages });
}

/** DELETE /api/chat?playgroundId=... — clears the history. */
export async function DELETE(request: NextRequest) {
  const userId = await requireUser();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const playgroundId = request.nextUrl.searchParams.get("playgroundId");
  if (!playgroundId) return Response.json({ error: "playgroundId is required" }, { status: 400 });
  const owned = await getOwnedPlayground(playgroundId);
  if (!owned.ok) return Response.json({ error: owned.error }, { status: owned.status });

  await db.chatMessage.deleteMany({ where: { userId, playgroundId } });
  return Response.json({ success: true });
}

/**
 * POST /api/chat
 *  - action "enhance": rewrites the user's prompt, returns { enhancedPrompt }.
 *  - otherwise: streams the assistant reply as plain text and saves both turns.
 */
export async function POST(request: NextRequest) {
  const userId = await requireUser();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const limited = rateLimit(`chat:${userId}`, 20, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  let body: ChatRequest;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return Response.json({ error: "Message is required" }, { status: 400 });
  if (message.length > MAX_MESSAGE) {
    return Response.json({ error: "Message is too long" }, { status: 413 });
  }

  if (body.action === "enhance") {
    try {
      const enhancedPrompt = await generate({
        system:
          "You rewrite programming requests to be clear and specific. Reply with the improved request only, no preamble, no quotes.",
        prompt: `Improve this request so a coding assistant can answer it well:\n\n${message}`,
        options: { temperature: 0.3, num_predict: 800 },
        timeoutMs: 20_000,
        signal: request.signal,
      });
      return Response.json({ enhancedPrompt: enhancedPrompt || message });
    } catch (error) {
      return aiError(error);
    }
  }

  // Only persist when the playground belongs to the caller.
  let playgroundId: string | null = null;
  if (body.playgroundId) {
    const owned = await getOwnedPlayground(body.playgroundId);
    if (owned.ok) playgroundId = body.playgroundId;
  }

  const mode: ChatMode = body.mode && body.mode in MODE_PROMPTS ? body.mode : "chat";
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE) }));

  let userContent = message;
  if (body.context?.code) {
    const code = body.context.code.slice(0, MAX_CONTEXT_CODE);
    userContent += `\n\nCurrent file${body.context.fileName ? ` (${body.context.fileName})` : ""}:\n\`\`\`${body.context.language ?? ""}\n${code}\n\`\`\``;
  }
  if (MODE_PROMPTS[mode]) userContent = `${MODE_PROMPTS[mode]}\n\n${userContent}`;

  const messages: ChatTurn[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history,
    { role: "user", content: userContent },
  ];

  try {
    const stream = await chatStream({
      messages,
      options: { temperature: 0.4, num_predict: 3072, num_ctx: 16384 },
      timeoutMs: 120_000,
      signal: request.signal,
      onDone: async (reply) => {
        if (!playgroundId || !reply.trim()) return;
        await db.chatMessage
          .createMany({
            data: [
              { userId, playgroundId, role: "user", content: message },
              { userId, playgroundId, role: "assistant", content: reply },
            ],
          })
          .catch((err) => console.error("Failed to save chat:", err));
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return aiError(error);
  }
}

function aiError(error: unknown) {
  const status = error instanceof OllamaError ? error.status : 500;
  const message = error instanceof Error ? error.message : "AI request failed";
  return Response.json({ error: message }, { status });
}
