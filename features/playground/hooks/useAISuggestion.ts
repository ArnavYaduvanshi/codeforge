"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { editor } from "monaco-editor";

export interface PendingSuggestion {
  text: string;
  /** Monaco model URI the suggestion belongs to. */
  uri: string;
  /** 1-based position where the suggestion was requested. */
  line: number;
  column: number;
}

export interface UseAISuggestionReturn {
  isEnabled: boolean;
  isLoading: boolean;
  suggestion: PendingSuggestion | null;
  lastError: string | null;
  toggleEnabled: () => void;
  /** Requests a suggestion at the cursor. `manual` bypasses the enabled switch. */
  fetchSuggestion: (ed: editor.IStandaloneCodeEditor, fileName: string, manual?: boolean) => Promise<void>;
  /** Read by the inline completions provider. */
  suggestionRef: React.RefObject<PendingSuggestion | null>;
  clearSuggestion: () => void;
}

const STORAGE_KEY = "codeforge:ai-suggestions";

/**
 * State machine for ghost-text suggestions:
 *   idle -> loading (request in flight) -> ready (shown as ghost text)
 *   ready -> idle on Tab (accepted), Esc, typing elsewhere, or a new request.
 * Each new request aborts the previous one, and a result is dropped if the
 * cursor moved while it was in flight.
 */
export function useAISuggestion(): UseAISuggestionReturn {
  // The editor is never server-rendered, so reading localStorage here is safe.
  const [isEnabled, setIsEnabled] = useState(
    () => typeof window === "undefined" || window.localStorage.getItem(STORAGE_KEY) !== "false"
  );
  const [isLoading, setIsLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<PendingSuggestion | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const suggestionRef = useRef<PendingSuggestion | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const clearSuggestion = useCallback(() => {
    suggestionRef.current = null;
    setSuggestion(null);
  }, []);

  const toggleEnabled = useCallback(() => {
    setIsEnabled((v) => {
      window.localStorage.setItem(STORAGE_KEY, String(!v));
      return !v;
    });
    abortRef.current?.abort();
    clearSuggestion();
  }, [clearSuggestion]);

  const fetchSuggestion = useCallback(
    async (ed: editor.IStandaloneCodeEditor, fileName: string, manual = false) => {
      if (!isEnabled && !manual) return;
      const model = ed.getModel();
      const position = ed.getPosition();
      if (!model || !position) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      clearSuggestion();
      setIsLoading(true);
      setLastError(null);

      const versionAtRequest = model.getAlternativeVersionId();
      try {
        const res = await fetch("/api/code-suggestion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileContent: model.getValue(),
            cursorLine: position.lineNumber - 1,
            cursorColumn: position.column - 1,
            fileName,
            suggestionType: "completion",
          }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Suggestion failed (${res.status})`);

        const text: string = data.suggestion ?? "";
        const now = ed.getPosition();
        const stale =
          controller.signal.aborted ||
          ed.getModel() !== model ||
          model.getAlternativeVersionId() !== versionAtRequest ||
          !now ||
          !now.equals(position);
        if (stale || !text.trim()) return;

        const pending: PendingSuggestion = {
          text,
          uri: model.uri.toString(),
          line: position.lineNumber,
          column: position.column,
        };
        suggestionRef.current = pending;
        setSuggestion(pending);
        // Ask Monaco to query the inline completions provider now.
        ed.trigger("ai", "editor.action.inlineSuggest.trigger", {});
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        const message = err instanceof Error ? err.message : "Suggestion failed";
        setLastError(message);
        if (manual) {
          const { toast } = await import("sonner");
          toast.error(message);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsLoading(false);
        }
      }
    },
    [isEnabled, clearSuggestion]
  );

  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    isEnabled,
    isLoading,
    suggestion,
    lastError,
    toggleEnabled,
    fetchSuggestion,
    suggestionRef,
    clearSuggestion,
  };
}
