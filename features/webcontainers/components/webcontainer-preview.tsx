"use client";

import { useEffect, useEffectEvent, useState } from "react";
import dynamic from "next/dynamic";
import type { WebContainer } from "@webcontainer/api";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, RotateCcw, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import type { TemplateFolder } from "@/features/playground/types";
import { cn } from "@/lib/utils";
import { runProject, useRunStore, type RunStep } from "../libs/run";

const TerminalView = dynamic(() => import("./terminal"), { ssr: false });

interface WebContainerPreviewProps {
  playgroundId: string;
  templateData: TemplateFolder;
  instance: WebContainer | null;
  isLoading: boolean;
  error: string | null;
}

const STEPS: { step: RunStep; label: string }[] = [
  { step: "mounting", label: "Mount files" },
  { step: "installing", label: "Install dependencies" },
  { step: "starting", label: "Start dev server" },
];
const ORDER: RunStep[] = ["idle", "mounting", "installing", "starting", "ready"];

export default function WebContainerPreview({
  playgroundId,
  templateData,
  instance,
  isLoading,
  error,
}: WebContainerPreviewProps) {
  const { step, message, serverUrl } = useRunStore();
  const [iframeKey, setIframeKey] = useState(0);
  // Reads the latest tree without making it an effect dependency: later edits
  // reach the container through writeFileSync, so the run must not restart on
  // every save.
  const startRun = useEffectEvent((wc: WebContainer) => {
    runProject(wc, templateData, playgroundId);
  });

  useEffect(() => {
    if (instance) startRun(instance);
  }, [instance, playgroundId]);

  const restart = () => {
    if (instance) runProject(instance, templateData, playgroundId, { force: true });
  };

  const bootError = error;
  const currentIndex = ORDER.indexOf(step);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Reload preview"
          disabled={!serverUrl}
          onClick={() => setIframeKey((k) => k + 1)}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
        <div className="flex-1 truncate rounded bg-muted px-2 py-1 font-mono text-xs text-muted-foreground">
          {serverUrl ?? "Waiting for dev server…"}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Open in new tab"
          disabled={!serverUrl}
          onClick={() => serverUrl && window.open(serverUrl, "_blank", "noopener")}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Restart (npm install + run)"
          disabled={!instance || step === "mounting" || step === "installing"}
          onClick={restart}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
      </div>

      <ResizablePanelGroup orientation="vertical" className="flex-1">
        <ResizablePanel defaultSize="65%" minSize="15%">
          {serverUrl ? (
            <iframe
              key={`${serverUrl}-${iframeKey}`}
              src={serverUrl}
              title="Preview"
              className="h-full w-full border-0 bg-white"
              allow="cross-origin-isolated; clipboard-read; clipboard-write"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6">
              {bootError ? (
                <div className="max-w-sm text-center text-sm">
                  <XCircle className="mx-auto mb-2 h-8 w-8 text-destructive" />
                  <p className="font-medium">Could not start the runtime</p>
                  <p className="mt-1 text-muted-foreground">{bootError}</p>
                </div>
              ) : (
                <>
                  <h3 className="text-sm font-medium">
                    {isLoading ? "Booting WebContainer…" : "Setting up your project"}
                  </h3>
                  <ol className="w-64 space-y-2">
                    {STEPS.map(({ step: s, label }) => {
                      const idx = ORDER.indexOf(s);
                      const done = step !== "error" && currentIndex > idx;
                      const active = step === s;
                      return (
                        <li key={s} className="flex items-center gap-2 text-sm">
                          {done ? (
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                          ) : active ? (
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                          ) : (
                            <span className="h-4 w-4 rounded-full border" />
                          )}
                          <span className={cn(!done && !active && "text-muted-foreground")}>{label}</span>
                        </li>
                      );
                    })}
                  </ol>
                  {step === "starting" && (
                    <p className="text-xs text-muted-foreground">Waiting for the server to listen on a port…</p>
                  )}
                  {step === "error" && (
                    <div className="max-w-sm text-center text-sm">
                      <p className="text-destructive">{message}</p>
                      <Button size="sm" variant="outline" className="mt-3" onClick={restart}>
                        <RotateCcw className="mr-2 h-3.5 w-3.5" /> Try again
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="35%" minSize="10%">
          <div className="flex h-full flex-col bg-background">
            <div className="flex h-7 shrink-0 items-center border-b px-3 text-xs font-medium text-muted-foreground">
              Terminal
            </div>
            <div className="min-h-0 flex-1">
              <TerminalView />
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
