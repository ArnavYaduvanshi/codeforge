import path from "path";
import { NextRequest } from "next/server";

import { scanTemplateDirectory, type TemplateFolder } from "@/features/playground/libs/path-to-json";
import { getOwnedPlayground } from "@/features/playground/actions/guards";
import { templatePaths, type TemplateKey } from "@/lib/template";

// Starters never change while the server runs, so parse each one once and
// keep it in memory. (The old version wrote output/<KEY>.json, read it back
// and deleted it on every request, which raced and failed on read-only hosts.)
const starterCache = new Map<TemplateKey, Promise<TemplateFolder>>();

function loadStarter(key: TemplateKey): Promise<TemplateFolder> {
  let cached = starterCache.get(key);
  if (!cached) {
    // Starter folders are shipped via outputFileTracingIncludes in next.config.ts,
    // so tell Turbopack not to trace this dynamic path (it would trace the whole repo).
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), templatePaths[key]);
    cached = scanTemplateDirectory(dir).catch((err) => {
      starterCache.delete(key); // don't cache failures
      throw err;
    });
    starterCache.set(key, cached);
  }
  return cached;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Missing playground ID" }, { status: 400 });
  }

  const result = await getOwnedPlayground(id);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }

  const templateKey = result.playground.template as TemplateKey;
  if (!templatePaths[templateKey]) {
    return Response.json({ error: "Invalid template" }, { status: 404 });
  }

  try {
    const tree = await loadStarter(templateKey);
    // Deep copy so callers can never mutate the cached tree.
    return Response.json(
      { success: true, templateJson: structuredClone(tree) },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error generating template JSON:", error);
    return Response.json({ error: "Failed to generate template" }, { status: 500 });
  }
}
