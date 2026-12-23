"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import Editor, { loader, type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor, IDisposable } from "monaco-editor";
import { useTheme } from "next-themes";
import { Loader2 } from "lucide-react";

import type { OpenFile } from "../types";
import { configureMonaco, defaultEditorOptions, getEditorLanguage } from "../libs/editor-config";
import type { UseAISuggestionReturn } from "../hooks/useAISuggestion";

// Self-hosted Monaco (copied to /public/monaco by scripts/copy-monaco.mjs).
loader.config({ paths: { vs: "/monaco/vs" } });

/** Typing one of these (or Enter) asks for a suggestion automatically. */
const TRIGGER_CHARS = new Set(["{", ".", "(", "=", ",", ":", ";", "\n"]);
const AUTO_TRIGGER_DELAY = 400;

interface PlaygroundEditorProps {
  activeFile: OpenFile;
  onContentChange: (content: string) => void;
  ai: UseAISuggestionReturn;
  onEditorReady?: (ed: editor.IStandaloneCodeEditor | null) => void;
}

let providerRegistered = false;

export function PlaygroundEditor({ activeFile, onContentChange, ai, onEditorReady }: PlaygroundEditorProps) {
  const { resolvedTheme } = useTheme();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const disposables = useRef<IDisposable[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the latest values reachable from Monaco callbacks registered once.
  const fileRef = useRef(activeFile);
  const aiRef = useRef(ai);
  useLayoutEffect(() => {
    fileRef.current = activeFile;
    aiRef.current = ai;
  });

  const handleBeforeMount = (monaco: Monaco) => {
    configureMonaco(monaco);
    if (providerRegistered) return;
    providerRegistered = true;

    // Ghost text: Monaco asks this provider for inline completions; we answer
    // with the pending AI suggestion if it was made for this exact spot.
    monaco.languages.registerInlineCompletionsProvider(
      { pattern: "**" },
      {
        provideInlineCompletions(model: editor.ITextModel, position: { lineNumber: number; column: number }) {
          const pending = aiRef.current.suggestionRef.current;
          if (
            !pending ||
            pending.uri !== model.uri.toString() ||
            pending.line !== position.lineNumber ||
            pending.column !== position.column
          ) {
            return { items: [] };
          }
          return {
            items: [
              {
                insertText: pending.text,
                range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column),
              },
            ],
          };
        },
        handleEndOfLifetime() {
          // Accepted (Tab), rejected (Esc) or invalidated by typing.
          aiRef.current.clearSuggestion();
        },
        disposeInlineCompletions() {},
      }
    );
  };

  const handleMount: OnMount = (ed, monaco) => {
    editorRef.current = ed;
    onEditorReady?.(ed);

    // Ctrl/Cmd+Space: ask the AI for a suggestion right now.
    ed.addAction({
      id: "codeforge.ai.suggest",
      label: "AI: Suggest code",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Space],
      run: (e) => {
        aiRef.current.fetchSuggestion(e as editor.IStandaloneCodeEditor, fileRef.current.id, true);
      },
    });

    disposables.current.push(
      ed.onDidChangeModelContent((e) => {
        const last = e.changes[e.changes.length - 1];
        if (!last || e.isFlush) return;
        const typed = last.text;
        if (timer.current) clearTimeout(timer.current);
        const shouldTrigger =
          typed.length > 0 &&
          typed.length <= 2 &&
          (TRIGGER_CHARS.has(typed[typed.length - 1]) || typed.includes("\n"));
        if (shouldTrigger && aiRef.current.isEnabled) {
          timer.current = setTimeout(() => {
            aiRef.current.fetchSuggestion(ed, fileRef.current.id);
          }, AUTO_TRIGGER_DELAY);
        }
      }),
      ed.onDidChangeCursorPosition((e) => {
        const pending = aiRef.current.suggestionRef.current;
        if (
          pending &&
          (e.position.lineNumber !== pending.line || e.position.column !== pending.column) &&
          e.reason !== 0 /* NotSet: typing that Monaco handles itself */
        ) {
          aiRef.current.clearSuggestion();
        }
      })
    );
    ed.focus();
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      disposables.current.forEach((d) => d.dispose());
      disposables.current = [];
      onEditorReady?.(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <Editor
      // One model per path: switching tabs keeps each file's undo history.
      path={activeFile.id}
      value={activeFile.content}
      language={getEditorLanguage(activeFile.fileExtension, activeFile.filename)}
      theme={resolvedTheme === "light" ? "light" : "vs-dark"}
      options={defaultEditorOptions}
      beforeMount={handleBeforeMount}
      onMount={handleMount}
      onChange={(value) => onContentChange(value ?? "")}
      loading={
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading editor…
        </div>
      }
    />
  );
}
