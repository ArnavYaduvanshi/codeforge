// Singleton around the WebContainer runtime.
//
// The browser allows exactly one WebContainer per page, and boot() throws if
// called twice. React effects run more than once (Strict Mode, client-side
// navigation back to the editor), so the boot promise lives at module level
// and every caller shares it.
import type { WebContainer, WebContainerProcess } from "@webcontainer/api";

let bootPromise: Promise<WebContainer> | null = null;

export function getWebContainer(): Promise<WebContainer> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("WebContainer can only run in the browser"));
  }
  if (!window.crossOriginIsolated) {
    return Promise.reject(
      new Error(
        "This page is not cross-origin isolated (COOP/COEP headers missing). Reload the page."
      )
    );
  }
  if (!bootPromise) {
    bootPromise = import("@webcontainer/api")
      .then(({ WebContainer }) => WebContainer.boot({ coep: "require-corp", workdirName: "project" }))
      .then((instance) => {
        // One global listener: whichever dev server comes up, the preview shows it.
        instance.on("server-ready", (_port, url) => {
          runtime.serverUrl = url;
          notifyServerReady(url);
        });
        return instance;
      })
      .catch((err) => {
        bootPromise = null; // allow a retry after a failed boot
        throw err;
      });
  }
  return bootPromise;
}

type ServerListener = (url: string | null) => void;
const serverListeners = new Set<ServerListener>();

export function onServerReady(listener: ServerListener) {
  serverListeners.add(listener);
  return () => {
    serverListeners.delete(listener);
  };
}

function notifyServerReady(url: string | null) {
  serverListeners.forEach((l) => l(url));
}

/**
 * What is currently running inside the container. Survives component
 * unmounts, so returning to the same playground reuses the running server
 * instead of reinstalling.
 */
export interface RuntimeState {
  playgroundId: string | null;
  serverUrl: string | null;
  devProcess: WebContainerProcess | null;
  shellProcess: WebContainerProcess | null;
  installed: boolean;
}

export const runtime: RuntimeState = {
  playgroundId: null,
  serverUrl: null,
  devProcess: null,
  shellProcess: null,
  installed: false,
};

export function killProcesses() {
  runtime.devProcess?.kill();
  runtime.shellProcess?.kill();
  runtime.devProcess = null;
  runtime.shellProcess = null;
  runtime.serverUrl = null;
  shellInput = null;
  notifyServerReady(null);
}

/** Empties the container's working directory before another project is mounted. */
export async function resetFileSystem(instance: WebContainer) {
  killProcesses();
  runtime.installed = false;
  const entries = await instance.fs.readdir("/");
  await Promise.all(
    entries.map((name) => instance.fs.rm(name, { recursive: true, force: true }).catch(() => {}))
  );
}

// ---------------------------------------------------------------------------
// Terminal plumbing. Process output goes to whichever terminal is mounted at
// the moment (the "sink"); output produced while no terminal is mounted is
// buffered and replayed when one attaches.
// ---------------------------------------------------------------------------
type Sink = (data: string) => void;
let sink: Sink | null = null;
let backlog = "";
const MAX_BACKLOG = 200_000;

export function setTerminalSink(next: Sink | null) {
  sink = next;
  if (sink && backlog) {
    sink(backlog);
    backlog = "";
  }
}

export function emit(data: string) {
  if (sink) sink(data);
  else backlog = (backlog + data).slice(-MAX_BACKLOG);
}

/** Pipes a process's output into the terminal; resolves with its exit code. */
export function pipeProcess(proc: WebContainerProcess): Promise<number> {
  proc.output
    .pipeTo(
      new WritableStream({
        write(chunk) {
          emit(chunk);
        },
      })
    )
    .catch(() => {});
  return proc.exit;
}

let shellInput: WritableStreamDefaultWriter<string> | null = null;

/** Starts an interactive `jsh` shell once; keystrokes go to sendToShell(). */
export async function ensureShell(instance: WebContainer, cols = 80, rows = 24) {
  if (runtime.shellProcess) return;
  const shell = await instance.spawn("jsh", { terminal: { cols, rows } });
  runtime.shellProcess = shell;
  shellInput = shell.input.getWriter();
  pipeProcess(shell).then(() => {
    if (runtime.shellProcess === shell) {
      runtime.shellProcess = null;
      shellInput = null;
    }
  });
}

export function sendToShell(data: string) {
  shellInput?.write(data).catch(() => {});
}

export function resizeShell(cols: number, rows: number) {
  runtime.shellProcess?.resize({ cols, rows });
  runtime.devProcess?.resize({ cols, rows });
}

// Keeps starters' dev servers from blocking on interactive prompts.
export const PROCESS_ENV = {
  BROWSER: "none",
  NG_CLI_ANALYTICS: "false",
  NEXT_TELEMETRY_DISABLED: "1",
  FORCE_COLOR: "1",
};
