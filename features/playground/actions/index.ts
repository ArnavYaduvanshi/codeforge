"use server";

// Every export here is a public POST endpoint (that is how server actions
// work), so each one checks the session and, where an id is passed in,
// that the caller owns the playground.
import { revalidatePath } from "next/cache";
import type { Prisma, Templates } from "@prisma/client";

import { db } from "@/lib/db";
import type { TemplateFolder } from "../types";
import { getOwnedPlayground, requireUserId } from "./guards";

export type TemplateKey = Templates;

export const toggleStarMarked = async (playgroundId: string, isChecked: boolean) => {
  try {
    const owned = await getOwnedPlayground(playgroundId);
    if (!owned.ok) return { success: false, error: owned.error, isMarked: !isChecked };

    if (isChecked) {
      await db.starMark.upsert({
        where: { userId_playgroundId: { userId: owned.userId, playgroundId } },
        update: { isMarked: true },
        create: { userId: owned.userId, playgroundId, isMarked: true },
      });
    } else {
      await db.starMark.deleteMany({ where: { userId: owned.userId, playgroundId } });
    }

    revalidatePath("/dashboard");
    return { success: true, isMarked: isChecked };
  } catch (error) {
    console.error("toggleStarMarked error:", error);
    return { success: false, error: "Failed to update favorite", isMarked: !isChecked };
  }
};

export const createPlayground = async (data: {
  title: string;
  template: TemplateKey;
  description?: string;
}) => {
  const userId = await requireUserId();
  const title = data.title?.trim();
  if (!title) throw new Error("Title is required");

  const playground = await db.playground.create({
    data: {
      title,
      description: data.description?.trim() || null,
      template: data.template,
      userId,
    },
  });
  revalidatePath("/dashboard");
  return playground;
};

export const getAllPlaygroundForUser = async () => {
  try {
    const userId = await requireUserId();
    return await db.playground.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        user: true,
        Starmark: { where: { userId }, select: { isMarked: true } },
      },
    });
  } catch (error) {
    console.error("getAllPlaygroundForUser error:", error);
    return [];
  }
};

/** Loads one playground (owned by the caller) with its saved file tree. */
export const getPlaygroundById = async (id: string) => {
  const owned = await getOwnedPlayground(id);
  if (!owned.ok) return null;

  return db.playground.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      template: true,
      templateFiles: { select: { content: true } },
    },
  });
};

export const deleteProjectById = async (id: string) => {
  const owned = await getOwnedPlayground(id);
  if (!owned.ok) throw new Error(owned.error);

  await db.playground.delete({ where: { id } });
  revalidatePath("/dashboard");
};

export const editProjectById = async (
  id: string,
  data: { title: string; description: string }
) => {
  const owned = await getOwnedPlayground(id);
  if (!owned.ok) throw new Error(owned.error);
  const title = data.title?.trim();
  if (!title) throw new Error("Title is required");

  await db.playground.update({
    where: { id },
    data: { title, description: data.description?.trim() || null },
  });
  revalidatePath("/dashboard");
};

export const duplicateProjectById = async (id: string) => {
  const owned = await getOwnedPlayground(id);
  if (!owned.ok) throw new Error(owned.error);

  const original = await db.playground.findUnique({
    where: { id },
    include: { templateFiles: true },
  });
  if (!original) throw new Error("Original playground not found");

  // The copy belongs to the caller (the old code gave it to the original owner).
  const copy = await db.playground.create({
    data: {
      title: `${original.title} (Copy)`,
      description: original.description,
      template: original.template,
      userId: owned.userId,
      templateFiles: {
        create: original.templateFiles.map((file) => ({
          content: file.content as Prisma.InputJsonValue,
        })),
      },
    },
  });

  revalidatePath("/dashboard");
  return copy;
};

/**
 * Persists the whole file tree for a playground. Stored as real JSON in the
 * Json column (the old code stringified it first, so it was double-encoded).
 */
export const SaveUpdatedCode = async (playgroundId: string, data: TemplateFolder) => {
  const owned = await getOwnedPlayground(playgroundId);
  if (!owned.ok) throw new Error(owned.error);

  const content = JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;
  const saved = await db.templateFile.upsert({
    where: { playgroundId },
    update: { content },
    create: { playgroundId, content },
  });
  // Touch the playground so "last updated" reflects code edits.
  await db.playground.update({ where: { id: playgroundId }, data: { updatedAt: new Date() } });
  return { id: saved.id, updatedAt: saved.updatedAt };
};
