import { inArray } from "drizzle-orm";
import type { NotificationType } from "@tessera/shared";
import type { Db, Tx } from "../db/client.js";
import { notifications, users } from "../db/schema.js";
import type { Bus } from "../lib/bus.js";
import { newId } from "../lib/ids.js";

export type NotifyInput = {
  type: NotificationType;
  actorId: string;
  recipientIds: string[];
  postId?: string;
  commentId?: string;
};

/**
 * Records notifications inside the caller's transaction and returns who was
 * notified. Push them in real time with `publish` only after the transaction
 * commits, so no one is told about something that rolled back.
 */
export async function recordNotifications(tx: Tx | Db, n: NotifyInput): Promise<string[]> {
  const recipients = [...new Set(n.recipientIds)].filter((id) => id !== n.actorId);
  if (recipients.length === 0) return [];
  const rows = recipients.map((recipientId) => ({
    id: newId(),
    recipientId,
    actorId: n.actorId,
    type: n.type,
    postId: n.postId ?? null,
    commentId: n.commentId ?? null,
  }));
  await tx.insert(notifications).values(rows);
  return recipients;
}

/** Real-time fan-out after commit; failures only cost the live update. */
export function makePublisher(bus: Bus, log: { warn: (o: object, m: string) => void }) {
  return async (recipientIds: string[], type: NotificationType, postId?: string) => {
    await Promise.all(
      recipientIds.map((id) =>
        bus.publish(id, { kind: "notification", type, postId }).catch((err: unknown) => {
          log.warn({ err }, "failed to publish notification");
        }),
      ),
    );
  };
}

/** Resolves @usernames to user ids (unknown names are ignored). */
export async function resolveMentions(db: Db | Tx, usernames: string[]): Promise<string[]> {
  if (usernames.length === 0) return [];
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.username, usernames.slice(0, 20)));
  return rows.map((r) => r.id);
}
