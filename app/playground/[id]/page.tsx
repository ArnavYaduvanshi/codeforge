"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { editor } from "monaco-editor";
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  FileText,
  Loader2,
  Monitor,
  Save,
  SaveAll,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AIChatSidePanel } from "@/features/ai-chat/components/ai-chat-sidepanel";
import { TemplateFileTree } from "@/features/playground/components/playground-explorer";
import { useAISuggestion } from "@/features/playground/hooks/useAISuggestion";
import { useEditorShortcuts } from "@/features/playground/hooks/use-editor-shortcuts";
import { useFileExplorer, type ContainerFs } from "@/features/playground/hooks/useFileExplorer";
import { usePlayground } from "@/features/playground/hooks/usePlayground";
import { collectFiles, getFileByPath, updateFileContentByPath } from "@/features/playground/libs";
import { getEditorLanguage } from "@/features/playground/libs/editor-config";
import type { TemplateFolder } from "@/features/playground/types";
import { useWebContainer } from "@/features/webcontainers/hooks/useWebContainer";
import { cn } from "@/lib/utils";

const PlaygroundEditor = dynamic(
  () => import("@/features/playground/components/playground-editor").then((m) => m.PlaygroundEditor),
  { ssr: false }
);
const WebContainerPreview = dynamic(
  () => import("@/features/webcontainers/components/webcontainer-preview"),
  { ssr: false }
);

/** Files worth opening first, in order of preference. */
const DEFAULT_FILES = [
  "src/App.tsx", "src/App.vue", "src/App.jsx", "app/page.tsx", "src/index.ts",
  "src/main.ts", "index.js", "src/index.tsx", "README.md", "package.json",
];

export default function MainPlaygroundPage() {
  const { id } = useParams<{ id: string }>();
  const { playgroundData, templateData, isLoading, error, saveTemplateData } = usePlayground(id);
  const container = useWebContainer();
  const ai = useAISuggestion();

  const {
    templateData: tree,
    openFiles,
    activeFileId,
    setPlaygroundId,
    setTemplateData,
    reset,
    openFile,
    setActiveFileId,
    closeFile,
    closeAllFiles,
    updateFileContent,
    markSaved,
    handleAddFile,
    handleAddFolder,
    handleDeleteFile,
    handleDeleteFolder,
    handleRenameFile,
    handleRenameFolder,
  } = useFileExplorer();

  const [showPreview, setShowPreview] = useState(true);
  const [showChat, setShowChat] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const openedDefault = useRef(false);

  // --- load --------------------------------------------------------------
  useEffect(() => {
    reset();
    setPlaygroundId(id);
    openedDefault.current = false;
  }, [id, reset, setPlaygroundId]);

  useEffect(() => {
    if (templateData) setTemplateData(templateData);
  }, [templateData, setTemplateData]);

  // Open a sensible first file once the tree is loaded.
  useEffect(() => {
    if (!tree || openedDefault.current) return;
    openedDefault.current = true;
    const path =
      DEFAULT_FILES.find((p) => getFileByPath(tree, p)) ?? collectFiles(tree)[0]?.path;
    const file = path ? getFileByPath(tree, path) : null;
    if (file && path) openFile(file, path);
  }, [tree, openFile]);

  const activeFile = openFiles.find((f) => f.id === activeFileId) ?? null;
  const dirtyFiles = openFiles.filter((f) => f.hasUnsavedChanges);
  const dirtyPaths = useMemo(() => new Set(dirtyFiles.map((f) => f.id)), [dirtyFiles]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (dirtyFiles.length === 0) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyFiles.length]);

  // --- container sync ----------------------------------------------------
  const fs: ContainerFs = useMemo(
    () => ({
      writeFileSync: container.writeFileSync,
      mkdir: container.mkdir,
      removePath: container.removePath,
      renamePath: container.renamePath,
    }),
    [container.writeFileSync, container.mkdir, container.removePath, container.renamePath]
  );

  const persistTree = useCallback(
    async (next: TemplateFolder) => {
      setTemplateData(next);
      await saveTemplateData(next);
    },
    [saveTemplateData, setTemplateData]
  );

  // --- save ----------------------------------------------------------------
  /**
   * Saves the given files: writes each one into the container (so the dev
   * server hot-reloads), then persists the whole tree once. Files are matched
   * by full path, so a same-named file in another folder is never touched.
   */
  const saveFiles = useCallback(
    async (ids: string[]) => {
      const state = useFileExplorer.getState();
      const base = state.templateData;
      if (!base || ids.length === 0) return;

      const toSave = state.openFiles.filter((f) => ids.includes(f.id));
      let next = base;
      const saved: Record<string, string> = {};
      for (const f of toSave) {
        next = updateFileContentByPath(next, f.id, f.content);
        saved[f.id] = f.content;
      }

      setIsSaving(true);
      try {
        await Promise.all(
          toSave.map((f) =>
            container.writeFileSync(f.id, f.content).catch((err) => console.warn("container write failed", err))
          )
        );
        await persistTree(next);
        markSaved(saved);
        toast.success(toSave.length === 1 ? `Saved ${toSave[0].id}` : `Saved ${toSave.length} files`);
      } catch (err) {
        console.error(err);
        toast.error(err instanceof Error ? err.message : "Failed to save");
      } finally {
        setIsSaving(false);
      }
    },
    [container, persistTree, markSaved]
  );

  const handleSave = useCallback(() => {
    if (activeFileId) saveFiles([activeFileId]);
  }, [activeFileId, saveFiles]);

  const handleSaveAll = useCallback(() => {
    const ids = useFileExplorer.getState().openFiles.filter((f) => f.hasUnsavedChanges).map((f) => f.id);
    if (ids.length === 0) return void toast.info("No unsaved changes");
    saveFiles(ids);
  }, [saveFiles]);

  useEditorShortcuts({
    onSave: handleSave,
    onSaveAll: handleSaveAll,
    onTogglePreview: () => setShowPreview((v) => !v),
  });

  const requestClose = (fileId: string) => {
    const f = openFiles.find((o) => o.id === fileId);
    if (f?.hasUnsavedChanges && !window.confirm(`${f.id} has unsaved changes. Close anyway?`)) return;
    closeFile(fileId);
  };

  const insertCode = useCallback((code: string) => {
    const ed = editorRef.current;
    if (!ed) return void toast.error("Open a file first");
    const selection = ed.getSelection();
    if (!selection) return;
    ed.executeEdits("ai-chat", [{ range: selection, text: code, forceMoveMarkers: true }]);
    ed.focus();
  }, []);

  // --- render ----------------------------------------------------------------
  if (error) {
    return (
      <SidebarInset className="flex h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <AlertCircle className="h-10 w-10 text-destructive" />
        <h2 className="text-lg font-semibold">Could not open this playground</h2>
        <p className="max-w-md text-sm text-muted-foreground">{error}</p>
        <Button asChild variant="outline">
          <Link href="/dashboard">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to dashboard
          </Link>
        </Button>
      </SidebarInset>
    );
  }

  if (isLoading || !tree) {
    return (
      <SidebarInset className="flex h-screen items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading playground…
        </div>
      </SidebarInset>
    );
  }

  return (
    <TooltipProvider>
      <TemplateFileTree
        data={tree}
        selectedPath={activeFileId}
        dirtyPaths={dirtyPaths}
        title={playgroundData?.title ?? "Explorer"}
        onFileSelect={(file, path) => openFile(file, path)}
        onAddFile={(file, parent) => handleAddFile(file, parent, fs, persistTree)}
        onAddFolder={(folder, parent) => handleAddFolder(folder, parent, fs, persistTree)}
        onDeleteFile={(file, parent) => handleDeleteFile(file, parent, fs, persistTree)}
        onDeleteFolder={(folder, parent) => handleDeleteFolder(folder, parent, fs, persistTree)}
        onRenameFile={(file, name, ext, parent) => handleRenameFile(file, name, ext, parent, fs, persistTree)}
        onRenameFolder={(folder, name, parent) => handleRenameFolder(folder, name, parent, fs, persistTree)}
      />

      <SidebarInset className="flex h-screen min-w-0 flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-5" />
          <Button variant="ghost" size="icon" className="h-8 w-8" title="Dashboard" asChild>
            <Link href="/dashboard">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-medium">{playgroundData?.title ?? "Playground"}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {playgroundData?.template} · {openFiles.length} open
              {dirtyFiles.length > 0 && ` · ${dirtyFiles.length} unsaved`}
            </p>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSave}
              disabled={!activeFile?.hasUnsavedChanges || isSaving}
              title="Save (Ctrl+S)"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="ml-1 hidden md:inline">Save</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveAll}
              disabled={dirtyFiles.length === 0 || isSaving}
              title="Save all (Ctrl+Shift+S)"
            >
              <SaveAll className="h-4 w-4" />
              <span className="ml-1 hidden md:inline">Save all</span>
            </Button>
            <Button
              variant={ai.isEnabled ? "secondary" : "ghost"}
              size="sm"
              onClick={ai.toggleEnabled}
              title={`AI suggestions ${ai.isEnabled ? "on" : "off"} (Ctrl+Space asks any time)`}
            >
              {ai.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span className="ml-1 hidden lg:inline">Suggest {ai.isEnabled ? "on" : "off"}</span>
            </Button>
            <Button
              variant={showChat ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setShowChat((v) => !v)}
              title="AI chat"
            >
              <Bot className="h-4 w-4" />
              <span className="ml-1 hidden lg:inline">Chat</span>
            </Button>
            <Button
              variant={showPreview ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setShowPreview((v) => !v)}
              title="Toggle preview (Ctrl+Shift+P)"
            >
              <Monitor className="h-4 w-4" />
              <span className="ml-1 hidden lg:inline">Preview</span>
            </Button>
          </div>
        </header>

        <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel id="editor" minSize="20%">
            <div className="flex h-full flex-col">
              {openFiles.length > 0 && (
                <div className="flex h-9 shrink-0 items-stretch overflow-x-auto border-b bg-muted/30">
                  {openFiles.map((f) => (
                    <div
                      key={f.id}
                      className={cn(
                        "group flex cursor-pointer items-center gap-1.5 border-r px-3 text-xs",
                        f.id === activeFileId ? "bg-background" : "text-muted-foreground hover:bg-background/60"
                      )}
                      onClick={() => setActiveFileId(f.id)}
                      onAuxClick={(e) => e.button === 1 && requestClose(f.id)}
                      title={f.id}
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-40 truncate">
                        {f.fileExtension ? `${f.filename}.${f.fileExtension}` : f.filename}
                      </span>
                      <button
                        type="button"
                        className="ml-1 flex h-4 w-4 items-center justify-center rounded hover:bg-muted"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestClose(f.id);
                        }}
                        aria-label={`Close ${f.id}`}
                      >
                        {f.hasUnsavedChanges ? (
                          <span className="h-2 w-2 rounded-full bg-primary group-hover:hidden" />
                        ) : null}
                        <X className={cn("h-3 w-3", f.hasUnsavedChanges && "hidden group-hover:block")} />
                      </button>
                    </div>
                  ))}
                  {openFiles.length > 1 && (
                    <button
                      type="button"
                      className="ml-auto px-3 text-xs text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        if (dirtyFiles.length && !window.confirm("Close all tabs and discard unsaved changes?")) return;
                        closeAllFiles();
                      }}
                    >
                      Close all
                    </button>
                  )}
                </div>
              )}
              <div className="min-h-0 flex-1">
                {activeFile ? (
                  <PlaygroundEditor
                    activeFile={activeFile}
                    onContentChange={(content) => updateFileContent(activeFile.id, content)}
                    ai={ai}
                    onEditorReady={(ed) => (editorRef.current = ed)}
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                    <FileText className="h-10 w-10 opacity-40" />
                    Select a file in the explorer to start editing
                  </div>
                )}
              </div>
            </div>
          </ResizablePanel>

          {showPreview && (
            <>
              <ResizableHandle withHandle />
              <ResizablePanel id="preview" defaultSize="45%" minSize="20%">
                <WebContainerPreview
                  playgroundId={id}
                  templateData={tree}
                  instance={container.instance}
                  isLoading={container.isLoading}
                  error={container.error}
                />
              </ResizablePanel>
            </>
          )}

          {showChat && (
            <>
              <ResizableHandle withHandle />
              <ResizablePanel id="chat" defaultSize="28%" minSize="18%">
                <AIChatSidePanel
                  key={id}
                  playgroundId={id}
                  onClose={() => setShowChat(false)}
                  onInsertCode={insertCode}
                  activeFile={
                    activeFile
                      ? {
                          path: activeFile.id,
                          content: activeFile.content,
                          language: getEditorLanguage(activeFile.fileExtension, activeFile.filename),
                        }
                      : null
                  }
                />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </SidebarInset>
    </TooltipProvider>
  );
}
