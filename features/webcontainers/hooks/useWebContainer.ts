"use client";

import { useCallback, useEffect, useState } from "react";
import type { WebContainer } from "@webcontainer/api";

import { getWebContainer } from "../libs/service";

export interface UseWebContainerReturn {
  instance: WebContainer | null;
  isLoading: boolean;
  error: string | null;
  /** Writes a file, creating parent folders as needed. Paths are relative to the project root. */
  writeFileSync: (path: string, content: string) => Promise<void>;
  mkdir: (path: string) => Promise<void>;
  removePath: (path: string) => Promise<void>;
  renamePath: (from: string, to: string) => Promise<void>;
}

const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/**
 * Gives components the shared WebContainer instance plus file-system helpers
 * that keep the container in step with the editor's tree (create, write,
 * delete, rename). Booting happens once per page in libs/service.ts.
 */
export function useWebContainer(): UseWebContainerReturn {
  const [instance, setInstance] = useState<WebContainer | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getWebContainer()
      .then((wc) => {
        if (!cancelled) setInstance(wc);
      })
      .catch((err: unknown) => {
        console.error("WebContainer boot failed:", err);
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to start WebContainer");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    // No teardown: the instance is a page-wide singleton and is reused when
    // the user comes back to the editor.
    return () => {
      cancelled = true;
    };
  }, []);

  const mkdir = useCallback(
    async (path: string) => {
      if (!instance || !path) return;
      await instance.fs.mkdir(path, { recursive: true });
    },
    [instance]
  );

  const writeFileSync = useCallback(
    async (path: string, content: string) => {
      if (!instance) return;
      const dir = parentOf(path);
      if (dir) await instance.fs.mkdir(dir, { recursive: true });
      await instance.fs.writeFile(path, content);
    },
    [instance]
  );

  const removePath = useCallback(
    async (path: string) => {
      if (!instance) return;
      await instance.fs.rm(path, { recursive: true, force: true });
    },
    [instance]
  );

  const renamePath = useCallback(
    async (from: string, to: string) => {
      if (!instance || from === to) return;
      await instance.fs.rename(from, to);
    },
    [instance]
  );

  return { instance, isLoading, error, writeFileSync, mkdir, removePath, renamePath };
}
