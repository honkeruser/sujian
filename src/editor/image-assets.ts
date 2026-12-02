import * as storage from "../lib/storage";
import { t } from "../locales/zh-CN";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_CACHE_BYTES = 50 * 1024 * 1024;

interface CachedAsset {
  url: string;
  size: number;
}

const cache = new Map<string, CachedAsset>();
const pending = new Map<string, Promise<string>>();
let cacheBytes = 0;

function mimeForPath(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  if (lower.endsWith(".gif")) {
    return "image/gif";
  }
  if (lower.endsWith(".webp")) {
    return "image/webp";
  }
  return "image/jpeg";
}

function trimCache(): void {
  while (cacheBytes > MAX_CACHE_BYTES) {
    const oldest = cache.keys().next().value;
    if (typeof oldest !== "string") {
      break;
    }
    const entry = cache.get(oldest);
    cache.delete(oldest);
    if (entry) {
      cacheBytes -= entry.size;
      URL.revokeObjectURL(entry.url);
    }
  }
}

export function loadAssetUrl(relPath: string): Promise<string> {
  const cached = cache.get(relPath);
  if (cached) {
    cache.delete(relPath);
    cache.set(relPath, cached);
    return Promise.resolve(cached.url);
  }
  const existing = pending.get(relPath);
  if (existing) {
    return existing;
  }
  const task = storage
    .imageRead(relPath)
    .then((bytes) => {
      const url = URL.createObjectURL(
        new Blob([bytes], { type: mimeForPath(relPath) }),
      );
      cache.set(relPath, { url, size: bytes.byteLength });
      cacheBytes += bytes.byteLength;
      trimCache();
      return url;
    })
    .finally(() => {
      pending.delete(relPath);
    });
  pending.set(relPath, task);
  return task;
}

export function assetExtension(file: File): string | null {
  const fromName = /\.([a-zA-Z0-9]+)$/.exec(file.name)?.[1]?.toLowerCase();
  if (fromName === "png" || fromName === "jpg" || fromName === "jpeg" || fromName === "gif" || fromName === "webp") {
    return fromName === "jpeg" ? "jpg" : fromName;
  }
  if (file.type === "image/png") {
    return "png";
  }
  if (file.type === "image/jpeg") {
    return "jpg";
  }
  if (file.type === "image/gif") {
    return "gif";
  }
  if (file.type === "image/webp") {
    return "webp";
  }
  return null;
}

export async function saveImageFile(
  file: File,
  pageId: string,
): Promise<string> {
  const extension = assetExtension(file);
  if (!extension) {
    throw new Error(t("editor.imageUnsupported"));
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(t("editor.imageTooLarge"));
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return storage.imageSave(pageId, Array.from(bytes), extension);
}

export function imageAltFromFile(file: File): string {
  return file.name.replace(/\.[^.]+$/, "") || t("editor.imageAlt");
}
