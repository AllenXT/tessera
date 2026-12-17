import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "../src/db/schema.js";
import { Client, signUp, useHarness } from "./harness.js";

const h = useHarness();

describe("auth", () => {
  it("registers, sets an httpOnly session cookie and returns the user", async () => {
    const c = new Client(h);
    const r = await c.req("POST", "/api/auth/register", {
      username: "Alice.Smith",
      email: "Alice@Example.com",
      password: "correct horse battery",
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      username: "alice.smith",
      email: "alice@example.com",
      displayName: "alice.smith",
    });
    const cookie = String(r.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect((await c.get("/api/auth/me")).status).toBe(200);
  });

  it("stores an argon2id hash, never the password", async () => {
    const c = await signUp(h);
    const [u] = await h.deps.db.select().from(users).where(eq(users.id, c.me.id));
    expect(u!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("rejects taken usernames and emails with 409", async () => {
    const a = await signUp(h, "taken_name");
    const dupName = await new Client(h).post("/api/auth/register", {
      username: "TAKEN_NAME",
      email: "other@example.com",
      password: "password123",
    });
    expect(dupName.status).toBe(409);
    expect(dupName.body).toMatchObject({ details: { field: "username" } });
    const dupEmail = await new Client(h).post("/api/auth/register", {
      username: "someone_else",
      email: `${a.me.username}@example.com`,
      password: "password123",
    });
    expect(dupEmail.status).toBe(409);
  });

  it("returns field-level validation errors", async () => {
    const r = await new Client(h).post("/api/auth/register", {
      username: "x",
      email: "nope",
      password: "short",
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error: "validation_error" });
  });

  it("logs in by username or email, and rejects a wrong password", async () => {
    const a = await signUp(h);
    for (const login of [a.me.username, `${a.me.username}@example.com`]) {
      const c = new Client(h);
      expect(
        (await c.post("/api/auth/login", { login, password: "correct horse battery" })).status,
      ).toBe(200);
      expect((await c.get("/api/auth/me")).status).toBe(200);
    }
    const bad = await new Client(h).post("/api/auth/login", {
      login: a.me.username,
      password: "wrong password",
    });
    expect(bad.status).toBe(401);
    const unknown = await new Client(h).post("/api/auth/login", {
      login: "nobody_here",
      password: "whatever1",
    });
    expect(unknown.status).toBe(401);
  });

  it("logout revokes the session server-side", async () => {
    const c = await signUp(h);
    const stolen = c.cookie;
    expect((await c.post("/api/auth/logout")).status).toBe(204);
    const replay = new Client(h);
    replay.cookie = stolen;
    expect((await replay.get("/api/auth/me")).status).toBe(401);
  });

  it("requires a session for protected routes", async () => {
    expect((await new Client(h).get("/api/feed")).status).toBe(401);
  });
});

describe("brute-force protection", () => {
  const limited = useHarness({ AUTH_RATE_LIMIT_MAX: "5" });
  it("rate-limits login attempts", async () => {
    const c = new Client(limited);
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) {
      codes.push((await c.post("/api/auth/login", { login: "ratelimited", password: "x" })).status);
    }
    expect(codes).toContain(429);
  });
});
