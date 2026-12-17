import { describe, expect, it } from "vitest";
import { compact, plural, timeAgo } from "@/lib/utils";

describe("formatting", () => {
  const now = Date.parse("2026-06-01T12:00:00Z");
  it("formats relative times", () => {
    expect(timeAgo("2026-06-01T11:59:40Z", now)).toBe("just now");
    expect(timeAgo("2026-06-01T09:00:00Z", now)).toBe("3 hr. ago");
    expect(timeAgo("2026-05-18T12:00:00Z", now)).toBe("2 wk. ago");
  });
  it("formats counts", () => {
    expect(compact(1234)).toBe("1.2K");
    expect(plural(1, "like")).toBe("1 like");
    expect(plural(1200, "like")).toBe("1,200 likes");
  });
});
