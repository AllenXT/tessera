import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { encode } from "blurhash";
import { eq } from "drizzle-orm";
import sharp, { type Sharp } from "sharp";
import type { Db } from "../db/client.js";
import { media, type MediaVariants } from "../db/schema.js";
import type { Storage } from "../lib/storage.js";
import { PUBLIC_PREFIX } from "../lib/storage.js";

const FULL_WIDTH = 1080; // display size
const THUMB_SIZE = 480; // square grid tile
const MAX_VIDEO_SECONDS = 60;

export type ProcessDeps = { db: Db; storage: Storage; ffmpegPath: string };

/** Compact (~30 chars) placeholder the UI paints while the real image loads. */
async function blurhashOf(img: Sharp): Promise<string> {
  const { data, info } = await img
    .clone()
    .resize(32, 32, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return encode(new Uint8ClampedArray(data), info.width, info.height, 4, 3);
}

/**
 * Makes the web renditions of an image. sharp drops all metadata by default,
 * which strips EXIF GPS coordinates from people's photos; .rotate() first
 * applies the EXIF orientation so nothing ends up sideways.
 */
async function renderImage(input: Buffer) {
  const base = sharp(input, { failOn: "error", limitInputPixels: 100_000_000 }).rotate();
  const full = await base
    .clone()
    .resize({ width: FULL_WIDTH, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const thumb = await base
    .clone()
    .resize(THUMB_SIZE, THUMB_SIZE, { fit: "cover", position: sharp.strategy.attention })
    .webp({ quality: 78 })
    .toBuffer();
  return {
    full: full.data,
    width: full.info.width,
    height: full.info.height,
    thumb,
    blurhash: await blurhashOf(base),
  };
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    p.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
    p.on("error", reject);
    p.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${stderr}`)),
    );
  });
}

/** Transcodes to H.264/AAC MP4 (plays everywhere) and grabs a poster frame. */
async function renderVideo(input: Buffer, ffmpeg: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "tessera-"));
  try {
    const src = path.join(dir, "in");
    const out = path.join(dir, "out.mp4");
    const poster = path.join(dir, "poster.png");
    await writeFile(src, input);
    await run(ffmpeg, [
      "-y",
      "-i",
      src,
      "-t",
      String(MAX_VIDEO_SECONDS),
      "-vf",
      "scale='min(720,iw)':-2",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "26",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      out,
    ]);
    await run(ffmpeg, ["-y", "-ss", "0.5", "-i", out, "-frames:v", "1", poster]).catch(() =>
      run(ffmpeg, ["-y", "-i", out, "-frames:v", "1", poster]),
    );
    const frame = sharp(await readFile(poster));
    const meta = await frame.metadata();
    const thumb = await frame
      .clone()
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: "cover" })
      .webp({ quality: 78 })
      .toBuffer();
    return {
      video: await readFile(out),
      thumb,
      width: meta.width ?? null,
      height: meta.height ?? null,
      blurhash: await blurhashOf(frame),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Worker job: original upload -> web renditions in the public prefix.
 * Idempotent (same keys every time), so BullMQ can safely retry it.
 */
export async function processMedia(
  deps: ProcessDeps,
  mediaId: string,
  final: boolean,
): Promise<void> {
  const [m] = await deps.db.select().from(media).where(eq(media.id, mediaId));
  if (!m || m.status === "ready") return;
  try {
    const original = await deps.storage.get(m.originalKey);
    const prefix = `${PUBLIC_PREFIX}${m.id}/`;
    const variants: MediaVariants = {};
    let dims: { width: number | null; height: number | null; blurhash: string };

    if (m.kind === "image") {
      const r = await renderImage(original);
      await deps.storage.put(`${prefix}full.webp`, r.full, "image/webp");
      await deps.storage.put(`${prefix}thumb.webp`, r.thumb, "image/webp");
      variants.full = `${prefix}full.webp`;
      variants.thumb = `${prefix}thumb.webp`;
      dims = r;
    } else {
      const r = await renderVideo(original, deps.ffmpegPath);
      await deps.storage.put(`${prefix}video.mp4`, r.video, "video/mp4");
      await deps.storage.put(`${prefix}poster.webp`, r.thumb, "image/webp");
      variants.full = `${prefix}video.mp4`;
      variants.thumb = `${prefix}poster.webp`;
      dims = r;
    }

    await deps.db
      .update(media)
      .set({
        status: "ready",
        variants,
        width: dims.width,
        height: dims.height,
        blurhash: dims.blurhash,
        error: null,
      })
      .where(eq(media.id, m.id));
  } catch (err) {
    // Only give up (and tell the user) once BullMQ has no retries left.
    if (final) {
      await deps.db
        .update(media)
        .set({ status: "failed", error: String((err as Error).message ?? err).slice(0, 500) })
        .where(eq(media.id, m.id));
    }
    throw err;
  }
}
