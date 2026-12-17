import type { Redis } from "ioredis";

type Listener = (payload: string) => void;

/**
 * Per-user event fan-out over Redis pub/sub. Any API instance can publish;
 * the instance holding the user's SSE connection receives it, so real-time
 * notifications work with more than one API replica.
 */
export interface Bus {
  publish(userId: string, payload: unknown): Promise<void>;
  subscribe(userId: string, listener: Listener): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export function createBus(publisher: Redis, subscriber: Redis, prefix: string): Bus {
  const channel = (userId: string) => `${prefix}:events:${userId}`;
  const listeners = new Map<string, Set<Listener>>();

  subscriber.on("message", (ch: string, message: string) => {
    for (const l of listeners.get(ch) ?? []) l(message);
  });

  return {
    async publish(userId, payload) {
      await publisher.publish(channel(userId), JSON.stringify(payload));
    },
    async subscribe(userId, listener) {
      const ch = channel(userId);
      let set = listeners.get(ch);
      if (!set) {
        set = new Set();
        listeners.set(ch, set);
        await subscriber.subscribe(ch);
      }
      set.add(listener);
      return async () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(ch) === set) {
          listeners.delete(ch);
          await subscriber.unsubscribe(ch);
        }
      };
    },
    async close() {
      listeners.clear();
      await subscriber.quit();
    },
  };
}
