import { beforeAll, describe, expect, it } from "vitest";
import { signUp, useHarness } from "./harness.js";

const h = useHarness();
let address = "";

beforeAll(async () => {
  address = await h.app.listen({ port: 0, host: "127.0.0.1" });
});

/** Redis subscribers on the user's event channel (0 once the stream released it). */
async function subscribers(userId: string): Promise<number> {
  const [, count] = (await h.deps.redis.pubsub(
    "NUMSUB",
    `${h.config.REDIS_PREFIX}:events:${userId}`,
  )) as [string, number];
  return count;
}

async function eventually(check: () => Promise<boolean>, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 25));
  }
}

function openStream(cookie: string) {
  const ac = new AbortController();
  const res = fetch(`${address}/api/notifications/stream`, {
    headers: { cookie },
    signal: ac.signal,
  });
  return { res, close: () => ac.abort() };
}

describe("notification stream lifecycle", () => {
  it("releases the subscription when the client disconnects", async () => {
    const user = await signUp(h);
    const stream = openStream(user.cookie);
    expect((await stream.res).status).toBe(200);
    await eventually(async () => (await subscribers(user.me.id)) === 1);

    stream.close();
    await eventually(async () => (await subscribers(user.me.id)) === 0);
  });

  it("cleans up when the client leaves before the subscription is ready", async () => {
    const user = await signUp(h);

    // Hold the Redis subscription back until the client has already gone.
    const bus = h.deps.bus;
    const original = bus.subscribe;
    let entered!: () => void;
    const subscribing = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let settled!: () => void;
    const subscribed = new Promise<void>((r) => (settled = r));
    bus.subscribe = async (userId, listener) => {
      entered();
      await gate;
      try {
        return await original(userId, listener);
      } finally {
        settled();
      }
    };

    try {
      const stream = openStream(user.cookie);
      expect((await stream.res).status).toBe(200);
      await subscribing;
      stream.close();
      await new Promise((r) => setTimeout(r, 200)); // let the server see the disconnect

      release();
      await subscribed;
      await eventually(async () => (await subscribers(user.me.id)) === 0);
    } finally {
      bus.subscribe = original;
    }
  });
});
