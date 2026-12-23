// Run pipeline: mount -> npm install -> npm run <dev|start|serve> -> server-ready.
import type { WebContainer } from "@webcontainer/api";
import { create } from "zustand";

import type { TemplateFolder } from "@/features/playground/types";
import { pickStartScript } from "@/features/playground/libs";
import { transformToWebContainerFormat } from "./transformer";
import {
  PROCESS_ENV,
  emit,
  ensureShell,
  onServerReady,
  pipeProcess,
  resetFileSystem,
  runtime,
} from "./service";

export type RunStep = "idle" | "mounting" | "installing" | "starting" | "ready" | "error";

/** Run status shared by every component (preview, header buttons). */
export const useRunStore = create<{
  step: RunStep;
  message: string | null;
  serverUrl: string | null;
}>(() => ({ step: "idle", message: null, serverUrl: null }));

const onStep = (step: RunStep, message?: string) =>
  useRunStore.setState({
    step,
    message: message ?? null,
    ...(step === "error" ? { serverUrl: null } : {}),
  });

onServerReady((url) => {
  useRunStore.setState(url ? { serverUrl: url, step: "ready", message: null } : { serverUrl: null });
});

let inFlight: { key: string; promise: Promise<void> } | null = null;

const banner = (text: string) => emit(`\r\n\x1b[1;36m❯ ${text}\x1b[0m\r\n`);

/**
 * Sets up and starts a project. Concurrent calls for the same playground share
 * one run (React may call effects twice). Returns when the dev server process
 * has been spawned; `server-ready` is reported separately by the service.
 */
export function runProject(
  instance: WebContainer,
  tree: TemplateFolder,
  playgroundId: string,
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  const key = `${playgroundId}:${force ? Date.now() : "auto"}`;
  if (inFlight && (inFlight.key === key || (!force && inFlight.key.startsWith(playgroundId + ":")))) {
    return inFlight.promise;
  }

  const promise = (async () => {
    // Same project already running: nothing to do.
    if (!force && runtime.playgroundId === playgroundId && runtime.devProcess) {
      onStep(runtime.serverUrl ? "ready" : "starting");
      return;
    }

    try {
      if (runtime.playgroundId !== playgroundId) {
        onStep("mounting");
        banner("Mounting project files");
        await resetFileSystem(instance);
        await instance.mount(transformToWebContainerFormat(tree));
        runtime.playgroundId = playgroundId;
      } else {
        // Restart: stop the old dev server but keep files and node_modules.
        runtime.devProcess?.kill();
        runtime.devProcess = null;
        runtime.serverUrl = null;
      }

      onStep("installing");
      banner("npm install");
      const install = await instance.spawn("npm", ["install"], { env: PROCESS_ENV });
      const installCode = await pipeProcess(install);
      if (installCode !== 0) throw new Error(`npm install failed with exit code ${installCode}`);
      runtime.installed = true;

      const script = pickStartScript(tree);
      if (!script) throw new Error("package.json has no dev, start or serve script");

      onStep("starting");
      banner(`npm run ${script}`);
      const dev = await instance.spawn("npm", ["run", script], { env: PROCESS_ENV });
      runtime.devProcess = dev;
      pipeProcess(dev).then((code) => {
        if (runtime.devProcess === dev) {
          runtime.devProcess = null;
          runtime.serverUrl = null;
          onStep("error", `Dev server exited with code ${code}`);
        }
      });

      await ensureShell(instance);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emit(`\r\n\x1b[31m${message}\x1b[0m\r\n`);
      onStep("error", message);
      await ensureShell(instance).catch(() => {});
    }
  })().finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });

  inFlight = { key, promise };
  return promise;
}
