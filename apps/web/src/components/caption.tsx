import { Fragment } from "react";
import { Link } from "react-router";
import { tokenizeCaption } from "@tessera/shared";

/** Caption with #hashtags and @mentions turned into links (same parser as the server). */
export function CaptionText({ text }: { text: string }) {
  return (
    <>
      {tokenizeCaption(text).map((t, i) => {
        if (t.type === "hashtag")
          return (
            <Link
              key={i}
              to={`/tags/${encodeURIComponent(t.tag)}`}
              className="text-sky-700 dark:text-sky-400"
            >
              {t.value}
            </Link>
          );
        if (t.type === "mention")
          return (
            <Link key={i} to={`/u/${t.username}`} className="text-sky-700 dark:text-sky-400">
              {t.value}
            </Link>
          );
        return <Fragment key={i}>{t.value}</Fragment>;
      })}
    </>
  );
}
