// Server-only helpers shared by server actions and route handlers.
// Deliberately NOT a "use server" file: exporting these from one would turn
// each of them into a public POST endpoint.
import type { Playground } from "@prisma/client";

import { currentUser } from "@/features/auth/actions";
import { db } from "@/lib/db";

export type OwnedPlaygroundResult =
  | { ok: true; playground: Playground; userId: string }
  | { ok: false; status: 401 | 404; error: string };

/**
 * Loads a playground and checks that it belongs to the signed-in user.
 * This is the fix for the IDOR flaw: every action that takes a playground id
 * goes through here instead of trusting the id from the client.
 * A playground owned by someone else answers 404, not 403, so ids of other
 * users' playgrounds cannot be probed.
 */
export async function getOwnedPlayground(id: string): Promise<OwnedPlaygroundResult> {
  const user = await currentUser();
  if (!user?.id) return { ok: false, status: 401, error: "Unauthorized" };

  const playground = await db.playground.findUnique({ where: { id } }).catch(() => null);
  if (!playground || playground.userId !== user.id) {
    return { ok: false, status: 404, error: "Playground not found" };
  }
  return { ok: true, playground, userId: user.id };
}

export async function requireUserId(): Promise<string> {
  const user = await currentUser();
  if (!user?.id) throw new Error("Unauthorized");
  return user.id;
}
