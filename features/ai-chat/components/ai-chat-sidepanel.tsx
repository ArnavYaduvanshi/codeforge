"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles, Square, Trash2, User, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MarkdownMessage } from "./markdown-message";

type Mode = "chat" | "review" | "fix" | "optimize";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  error?: boolean;
}

interface AIChatSidePanelProps {
  playgroundId: string;
  onClose: () => void;
  /** The file in the editor, offered as context. */
  activeFile?: { path: string; content: string; language: string } | null;
  onInsertCode?: (code: string) => void;
}

const MODES: { value: Mode; label: string }[] = [
  { value: "chat", label: "Chat" },
  { value: "review", label: "Review" },
  { value: "fix", label: "Fix bugs" },
  { value: "optimize", label: "Optimize" },
];

const newId = () => Math.random().toString(36).slice(2);

export function AIChatSidePanel({ playgroundId, onClose, activeFile, onInsertCode }: AIChatSidePanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [includeFile, setIncludeFile] = useState(true);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Load saved history for this playground.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chat?playgroundId=${encodeURIComponent(playgroundId)}`)
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((data: { messages?: { id: string; role: string; content: string }[] }) => {
        if (cancelled) return;
        setMessages(
          (data.messages ?? []).map((m) => ({
            id: m.id,
            role: m.role === "assistant" ? "assistant" : "user",
            content: m.content,
          }))
        );
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoadingHistory(false));
    return () => {
      cancelled = true;
    };
  }, [playgroundId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || isStreaming) return;

    const history = messages.filter((m) => !m.error).slice(-10).map(({ role, content }) => ({ role, content }));
    const userMsg: ChatMessage = { id: newId(), role: "user", content: text };
    const assistantId = newId();
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", content: "" }]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          mode,
          playgroundId,
          history,
          context:
            includeFile && activeFile
              ? { fileName: activeFile.path, code: activeFile.content, language: activeFile.language }
              : undefined,
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        const snapshot = acc;
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: snapshot } : m)));
      }
      if (!acc.trim()) throw new Error("The model returned an empty reply");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId && !m.content ? { ...m, content: "_Stopped._" } : m))
        );
      } else {
        const message = err instanceof Error ? err.message : "Something went wrong";
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: message, error: true } : m))
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  }, [input, isStreaming, messages, mode, playgroundId, includeFile, activeFile]);

  const enhance = async () => {
    const text = input.trim();
    if (!text || isEnhancing) return;
    setIsEnhancing(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, action: "enhance" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not enhance prompt");
      setInput(data.enhancedPrompt);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not enhance prompt");
    } finally {
      setIsEnhancing(false);
    }
  };

  const clearHistory = async () => {
    abortRef.current?.abort();
    setMessages([]);
    await fetch(`/api/chat?playgroundId=${encodeURIComponent(playgroundId)}`, { method: "DELETE" }).catch(
      () => {}
    );
  };

  return (
    <div className="flex h-full flex-col border-l bg-background">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Bot className="h-4 w-4" /> AI Assistant
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" title="Clear chat" onClick={clearHistory}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" title="Close" onClick={onClose}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {loadingHistory ? (
          <div className="flex justify-center py-8 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            <Bot className="mx-auto mb-2 h-8 w-8 opacity-50" />
            Ask about your code, or pick a mode to review, fix or optimize the open file.
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={cn("flex gap-2", m.role === "user" && "flex-row-reverse")}>
              <div
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                  m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"
                )}
              >
                {m.role === "user" ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
              </div>
              <div
                className={cn(
                  "min-w-0 max-w-[85%] rounded-lg px-3 py-2",
                  m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted/60",
                  m.error && "border border-destructive/50 bg-destructive/10 text-destructive"
                )}
              >
                {m.role === "user" || m.error ? (
                  <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                ) : m.content ? (
                  <MarkdownMessage content={m.content} onInsertCode={onInsertCode} />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                )}
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 space-y-2 border-t p-3">
        <div className="flex items-center gap-2 text-xs">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
            className="h-7 rounded-md border bg-background px-2"
            aria-label="Mode"
          >
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-1 text-muted-foreground">
            <input
              type="checkbox"
              checked={includeFile}
              onChange={(e) => setIncludeFile(e.target.checked)}
              disabled={!activeFile}
            />
            <span className="truncate">{activeFile ? `Include ${activeFile.path}` : "No file open"}</span>
          </label>
        </div>
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask anything… (Enter to send, Shift+Enter for a new line)"
          rows={3}
          className="resize-none text-sm"
        />
        <div className="flex justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={enhance}
            disabled={!input.trim() || isEnhancing || isStreaming}
            title="Rewrite the prompt to be clearer"
          >
            {isEnhancing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
            Enhance
          </Button>
          {isStreaming ? (
            <Button size="sm" variant="secondary" onClick={() => abortRef.current?.abort()}>
              <Square className="mr-1 h-3.5 w-3.5" /> Stop
            </Button>
          ) : (
            <Button size="sm" onClick={send} disabled={!input.trim()}>
              <Send className="mr-1 h-3.5 w-3.5" /> Send
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
