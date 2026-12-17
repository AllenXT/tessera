import { ALLOWED_UPLOAD_TYPES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@tessera/shared";
import { api } from "./api";

export function validateFile(file: File): string | null {
  if (!(ALLOWED_UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    return `${file.name}: unsupported file type`;
  }
  const max = file.type.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > max) return `${file.name}: larger than ${Math.round(max / 1024 / 1024)} MB`;
  return null;
}

/** PUT with progress events (fetch cannot report upload progress yet). */
function putWithProgress(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(file);
  });
}

/**
 * Direct-to-storage upload: ask the API for a presigned URL, send the bytes
 * straight to object storage, then tell the API it arrived.
 */
export async function uploadFile(file: File, onProgress: (fraction: number) => void = () => {}) {
  const presigned = await api.presign({
    contentType: file.type as (typeof ALLOWED_UPLOAD_TYPES)[number],
    size: file.size,
  });
  await putWithProgress(presigned.uploadUrl, file, presigned.headers, onProgress);
  return api.completeUpload(presigned.mediaId);
}
