import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { Media, PresignUploadInput, PresignUploadResult } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { media } from "../db/schema.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { ORIGINALS_PREFIX } from "../lib/storage.js";
import { mediaDto } from "../services/views.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * Two-step direct upload:
 *  1. POST /uploads returns a short-lived presigned PUT URL. The browser
 *     sends the file straight to object storage; the API never carries the
 *     bytes, so it stays small and cheap to scale.
 *  2. POST /uploads/:id/complete checks the object really arrived (and has
 *     the promised size) and queues it for processing.
 */
export const uploadRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    app.post(
      "/uploads",
      {
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        schema: {
          tags: ["media"],
          body: PresignUploadInput,
          response: { 201: PresignUploadResult },
        },
      },
      async (req, reply) => {
        const me = requireUser(req);
        const { contentType, size } = req.body;
        const id = newId();
        const key = `${ORIGINALS_PREFIX}${me.id}/${id}`;
        await ctx.db.insert(media).values({
          id,
          ownerId: me.id,
          kind: contentType.startsWith("video/") ? "video" : "image",
          contentType,
          size,
          originalKey: key,
        });
        const uploadUrl = await ctx.storage.presignPut(key, contentType, size);
        return reply
          .code(201)
          .send({
            mediaId: id,
            uploadUrl,
            method: "PUT",
            headers: { "Content-Type": contentType },
          });
      },
    );

    app.post(
      "/uploads/:id/complete",
      { schema: { tags: ["media"], params: IdParams, response: { 200: Media } } },
      async (req) => {
        const me = requireUser(req);
        const [m] = await ctx.db.select().from(media).where(eq(media.id, req.params.id));
        if (!m) throw notFound("Upload");
        if (m.ownerId !== me.id) throw forbidden();
        if (m.status !== "pending") return mediaDto(m, ctx.storage); // idempotent

        const head = await ctx.storage.head(m.originalKey);
        if (!head) throw conflict("The file has not been uploaded yet");
        if (head.size !== m.size) throw badRequest("Uploaded size does not match");

        const [updated] = await ctx.db
          .update(media)
          .set({ status: "processing" })
          .where(eq(media.id, m.id))
          .returning();
        await ctx.jobs.processMedia(m.id);
        return mediaDto(updated!, ctx.storage);
      },
    );

    app.get(
      "/media/:id",
      { schema: { tags: ["media"], params: IdParams, response: { 200: Media } } },
      async (req) => {
        requireUser(req);
        const [m] = await ctx.db.select().from(media).where(eq(media.id, req.params.id));
        if (!m) throw notFound("Media");
        return mediaDto(m, ctx.storage);
      },
    );
  };
