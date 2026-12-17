import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Config } from "../config.js";

/** Originals uploaded by browsers; private. */
export const ORIGINALS_PREFIX = "uploads/";
/** Processed renditions; world-readable through PUBLIC_MEDIA_URL. */
export const PUBLIC_PREFIX = "public/";

export interface Storage {
  /** URL a browser can PUT exactly `size` bytes of `contentType` to, for a few minutes. */
  presignPut(key: string, contentType: string, size: number): Promise<string>;
  head(key: string): Promise<{ size: number; contentType: string | undefined } | null>;
  get(key: string): Promise<Buffer>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(keys: string[]): Promise<void>;
  publicUrl(key: string): string;
  /** Creates the bucket, its public-read policy and CORS rules if missing. */
  ensureBucket(allowedOrigins: string[]): Promise<void>;
}

export function createStorage(config: Config): Storage {
  const credentials = { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY };
  const common = {
    region: config.S3_REGION,
    credentials,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    // Only send checksums when an operation requires them: browsers doing a
    // presigned PUT cannot compute the CRC32 the SDK would otherwise sign.
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    responseChecksumValidation: "WHEN_REQUIRED" as const,
  };
  const s3 = new S3Client({ ...common, endpoint: config.S3_ENDPOINT });
  // Presigned URLs embed the host in the signature, so they are signed for
  // the endpoint browsers actually reach.
  const presigner = new S3Client({ ...common, endpoint: config.S3_PUBLIC_ENDPOINT });
  const Bucket = config.S3_BUCKET;
  const base = config.PUBLIC_MEDIA_URL.replace(/\/$/, "");

  return {
    presignPut: (key, contentType, size) =>
      getSignedUrl(
        presigner,
        new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: size }),
        { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length"]) },
      ),

    async head(key) {
      try {
        const r = await s3.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { size: r.ContentLength ?? 0, contentType: r.ContentType };
      } catch (err) {
        if (
          (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404
        ) {
          return null;
        }
        throw err;
      }
    },

    async get(key) {
      const r = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },

    async put(key, body, contentType) {
      await s3.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          // Renditions are immutable (new upload = new key), so cache forever.
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
    },

    async delete(keys) {
      if (keys.length === 0) return;
      await s3.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
    },

    publicUrl: (key) => `${base}/${key}`,

    async ensureBucket(allowedOrigins) {
      try {
        await s3.send(new HeadBucketCommand({ Bucket }));
      } catch {
        await s3.send(new CreateBucketCommand({ Bucket }));
      }
      const policy = {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { AWS: ["*"] },
            Action: ["s3:GetObject"],
            Resource: [`arn:aws:s3:::${Bucket}/${PUBLIC_PREFIX}*`],
          },
        ],
      };
      await s3.send(new PutBucketPolicyCommand({ Bucket, Policy: JSON.stringify(policy) }));
      // Browsers upload straight to the bucket, so it must answer CORS preflights.
      await s3.send(
        new PutBucketCorsCommand({
          Bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: allowedOrigins,
                AllowedMethods: ["PUT", "GET", "HEAD"],
                AllowedHeaders: ["*"],
                ExposeHeaders: ["ETag"],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
    },
  };
}
