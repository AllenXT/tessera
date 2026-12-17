import { describe, expect, it } from "vitest";
import { extractHashtags, extractMentions, tokenizeCaption } from "./text.js";

describe("caption parsing", () => {
  it("splits text, hashtags and mentions", () => {
    expect(tokenizeCaption("Sunset with @Alice.B #Travel!")).toEqual([
      { type: "text", value: "Sunset with " },
      { type: "mention", value: "@Alice.B", username: "alice.b" },
      { type: "text", value: " " },
      { type: "hashtag", value: "#Travel", tag: "travel" },
      { type: "text", value: "!" },
    ]);
  });

  it("does not treat email addresses or mid-word signs as tokens", () => {
    expect(extractMentions("mail me at a@b.com")).toEqual([]);
    expect(extractHashtags("C#sharp")).toEqual([]);
  });

  it("dedupes case-insensitively and drops trailing dots", () => {
    expect(extractHashtags("#Food #food #food. #Café")).toEqual(["food", "café"]);
    expect(extractMentions("thanks @bob. and @BOB")).toEqual(["bob"]);
  });

  it("round-trips the original text", () => {
    const s = "a #b @c. d #e_f";
    expect(
      tokenizeCaption(s)
        .map((t) => t.value)
        .join(""),
    ).toBe(s);
  });
});
