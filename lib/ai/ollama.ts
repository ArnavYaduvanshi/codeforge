// Thin client for Ollama Cloud (https://ollama.com). Same API as a local
// Ollama, plus a Bearer key. URL, key and models come from the environment.
export const OLLAMA_URL = (process.env.OLLAMA_URL || "https://ollama.com").replace(/\/$/, "");
const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY;
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "gpt-oss:120b";
export const OLLAMA_SUGGESTION_MODEL = process.env.OLLAMA_SUGGESTION_MODEL || "gpt-oss:20b";

/**
 * Cloud models all "think" before answering, and thinking tokens count toward
 * num_predict. Keep it minimal: gpt-oss cannot turn thinking off, only lower it.
 */
function thinkFor(model: string): boolean | "low" {
  return model.startsWith("gpt-oss") ? "low" : false;
}

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Ollama option names (num_predict / num_ctx, not max_tokens / context_length). */
export interface OllamaOptions {
  temperature?: number;
  top_p?: number;
  num_predict?: number;
  num_ctx?: number;
  stop?: string[];
}

export class OllamaError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** Combines a timeout with an optional caller signal (e.g. the request's). */
function withTimeout(timeoutMs: number, signal?: AbortSignal) {
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (signal) signals.push(signal);
  return AbortSignal.any(signals);
}

async function post(path: string, body: unknown, timeoutMs: number, signal?: AbortSignal) {
  if (!OLLAMA_API_KEY && OLLAMA_URL.includes("ollama.com")) {
    throw new OllamaError("AI is not configured: set OLLAMA_API_KEY (create one at ollama.com/settings/keys)", 503);
  }
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {}),
      },
      body: JSON.stringify(body),
      signal: withTimeout(timeoutMs, signal),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new OllamaError("The AI model took too long to answer", 504);
    }
    throw new OllamaError(
      `Cannot reach the AI service at ${OLLAMA_URL}`,
      503
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new OllamaError(
      res.status === 401 || res.status === 403
        ? "Ollama rejected the API key. Check OLLAMA_API_KEY."
        : res.status === 429
          ? "AI usage limit reached on Ollama. Try again later."
          : res.status === 404
            ? `Model "${(body as { model?: string }).model}" not found on ${OLLAMA_URL}`
            : `Ollama error ${res.status}: ${text.slice(0, 200)}`,
      502
    );
  }
  return res;
}

/** One-shot completion (no streaming). */
export async function generate(opts: {
  prompt: string;
  system?: string;
  model?: string;
  options?: OllamaOptions;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const res = await post(
    "/api/generate",
    {
      model: opts.model ?? OLLAMA_MODEL,
      prompt: opts.prompt,
      system: opts.system,
      stream: false,
      think: thinkFor(opts.model ?? OLLAMA_MODEL),
      options: opts.options,
    },
    opts.timeoutMs ?? 30_000,
    opts.signal
  );
  const data = (await res.json()) as { response?: string };
  return (data.response ?? "").trim();
}

/**
 * Streaming chat. Ollama answers with NDJSON lines; this turns them into a
 * plain text stream of the reply, and calls onDone with the full text.
 */
export async function chatStream(opts: {
  messages: ChatTurn[];
  model?: string;
  options?: OllamaOptions;
  timeoutMs?: number;
  signal?: AbortSignal;
  onDone?: (fullText: string) => void | Promise<void>;
}): Promise<ReadableStream<Uint8Array>> {
  const res = await post(
    "/api/chat",
    {
      model: opts.model ?? OLLAMA_MODEL,
      messages: opts.messages,
      stream: true,
      think: thinkFor(opts.model ?? OLLAMA_MODEL),
      options: opts.options,
    },
    opts.timeoutMs ?? 120_000,
    opts.signal
  );
  if (!res.body) throw new OllamaError("Empty response from Ollama");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let full = "";

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) {
        if (buffer.trim()) handleLine(buffer, controller);
        controller.close();
        await opts.onDone?.(full);
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line, controller);
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });

  function handleLine(line: string, controller: ReadableStreamDefaultController<Uint8Array>) {
    if (!line.trim()) return;
    try {
      const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string };
      if (chunk.error) {
        controller.enqueue(encoder.encode(`\n\n[AI error: ${chunk.error}]`));
        return;
      }
      const text = chunk.message?.content ?? "";
      if (text) {
        full += text;
        controller.enqueue(encoder.encode(text));
      }
    } catch {
      /* ignore partial / malformed lines */
    }
  }
}
