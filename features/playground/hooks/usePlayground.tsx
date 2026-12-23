"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { getPlaygroundById, SaveUpdatedCode } from "@/features/playground/actions";
import type { PlaygroundData, TemplateFolder } from "@/features/playground/types";

interface UsePlaygroundReturn {
  playgroundData: PlaygroundData | null;
  templateData: TemplateFolder | null;
  isLoading: boolean;
  error: string | null;
  loadPlayground: () => Promise<void>;
  saveTemplateData: (data: TemplateFolder) => Promise<void>;
}

const isTree = (v: unknown): v is TemplateFolder =>
  !!v && typeof v === "object" && Array.isArray((v as TemplateFolder).items);

/**
 * Reads the saved tree. New saves store real JSON; older rows stored a JSON
 * string inside the Json column, so both shapes are accepted.
 */
function parseSavedTree(raw: unknown): TemplateFolder | null {
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return isTree(raw) ? raw : null;
}

/**
 * Loads a playground: its saved tree if there is one, otherwise the starter
 * template from GET /api/template/[id].
 */
export const usePlayground = (id: string): UsePlaygroundReturn => {
  const [playgroundData, setPlaygroundData] = useState<PlaygroundData | null>(null);
  const [templateData, setTemplateData] = useState<TemplateFolder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPlayground = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getPlaygroundById(id);
      if (!data) throw new Error("Playground not found or you do not have access to it");
      setPlaygroundData({
        id: data.id,
        title: data.title,
        description: data.description,
        template: data.template,
      });

      const saved = parseSavedTree(data.templateFiles?.[0]?.content);
      if (saved) {
        setTemplateData(saved);
        return;
      }

      const res = await fetch(`/api/template/${id}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to load template (${res.status})`);
      }
      const { templateJson } = await res.json();
      setTemplateData(
        isTree(templateJson)
          ? templateJson
          : { folderName: "Root", items: Array.isArray(templateJson) ? templateJson : [] }
      );
    } catch (err) {
      console.error("Error loading playground:", err);
      const message = err instanceof Error ? err.message : "Failed to load playground";
      setError(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  const saveTemplateData = useCallback(
    async (data: TemplateFolder) => {
      await SaveUpdatedCode(id, data);
      setTemplateData(data);
    },
    [id]
  );

  useEffect(() => {
    // Data fetching on mount / id change; state updates happen as the fetch progresses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPlayground();
  }, [loadPlayground]);

  return { playgroundData, templateData, isLoading, error, loadPlayground, saveTemplateData };
};
