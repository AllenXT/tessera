import { describe, expect, it } from "vitest";
import { CreatePostInput, PresignUploadInput, RegisterInput } from "./schemas.js";

describe("schemas", () => {
  it("normalizes usernames and emails", () => {
    const r = RegisterInput.parse({
      username: " Alice_1 ",
      email: "A@Example.COM",
      password: "password1",
    });
    expect(r.username).toBe("alice_1");
    expect(r.email).toBe("a@example.com");
  });

  it("rejects bad usernames", () => {
    for (const username of ["ab", "has space", "UPPER!", "x".repeat(31)]) {
      expect(
        RegisterInput.safeParse({ username, email: "a@b.co", password: "password1" }).success,
      ).toBe(false);
    }
  });

  it("limits upload size by media kind", () => {
    expect(
      PresignUploadInput.safeParse({ contentType: "image/jpeg", size: 21 * 1024 * 1024 }).success,
    ).toBe(false);
    expect(
      PresignUploadInput.safeParse({ contentType: "video/mp4", size: 21 * 1024 * 1024 }).success,
    ).toBe(true);
    expect(PresignUploadInput.safeParse({ contentType: "application/pdf", size: 10 }).success).toBe(
      false,
    );
  });

  it("requires 1-10 media per post", () => {
    expect(CreatePostInput.safeParse({ mediaIds: [] }).success).toBe(false);
    const id = "0190f0a0-0000-7000-8000-000000000000";
    expect(CreatePostInput.parse({ mediaIds: [id] }).caption).toBe("");
  });
});
