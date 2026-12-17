import { createHmac, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { sessions, users } from "../db/schema.js";

export const SESSION_COOKIE = "tessera_session";

export type SessionUser = { id: string; username: string };

/**
 * Server-side sessions. The browser holds a random 256-bit token in an
 * httpOnly cookie (unreadable by JavaScript, so XSS cannot steal it); the
 * database stores only HMAC(secret, token), so a leaked table is useless.
 * Unlike a stateless JWT, a session can be revoked instantly by deleting its row.
 */
export class SessionStore {
  constructor(
    private db: Db,
    private secret: string,
    private ttlDays: number,
  ) {}

  private idFor(token: string): string {
    return createHmac("sha256", this.secret).update(token).digest("hex");
  }

  get ttlSeconds(): number {
    return this.ttlDays * 24 * 3600;
  }

  async create(userId: string, userAgent?: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.db.insert(sessions).values({
      id: this.idFor(token),
      userId,
      userAgent: userAgent?.slice(0, 256),
      expiresAt: new Date(Date.now() + this.ttlSeconds * 1000),
    });
    return token;
  }

  async resolve(token: string): Promise<SessionUser | null> {
    if (token.length > 100) return null;
    const [row] = await this.db
      .select({ id: users.id, username: users.username })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, this.idFor(token)), gt(sessions.expiresAt, new Date())))
      .limit(1);
    return row ?? null;
  }

  async destroy(token: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.id, this.idFor(token)));
  }

  async purgeExpired(): Promise<number> {
    const r = await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    return r.rowCount ?? 0;
  }
}
