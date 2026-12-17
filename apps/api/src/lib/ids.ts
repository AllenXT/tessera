import { v7 } from "uuid";

/** Time-ordered UUIDv7: sorts by creation time, so it doubles as a cursor. */
export const newId = (): string => v7();
