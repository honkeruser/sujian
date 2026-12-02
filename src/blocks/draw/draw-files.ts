import type {
  BinaryFileData,
  BinaryFiles,
} from "@excalidraw/excalidraw/types/types";
import type { FileId } from "@excalidraw/excalidraw/types/element/types";
import * as storage from "../../lib/storage";

const ASSET_PREFIX = ".sujian/assets/";
const LEGACY_ASSET_PREFIX = "assets/";

function normalizeAssetPath(path: string): string {
  return path.startsWith(".sujian/") ? path : `.sujian/${path}`;
}

function isSavedAssetId(id: string): boolean {
  return id.startsWith(ASSET_PREFIX) || id.startsWith(LEGACY_ASSET_PREFIX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mimeToExtension(mime: string): string | null {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

function dataUrlToBytes(
  dataUrl: string,
): { bytes: number[]; ext: string } | null {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) {
    return null;
  }
  const ext = mimeToExtension(match[1] ?? "");
  if (!ext) {
    return null;
  }
  try {
    const binary = atob(match[2] ?? "");
    const bytes = new Array<number>(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return { bytes, ext };
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("image could not be read"));
      }
    };
    reader.onerror = () => reject(new Error("image could not be read"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves embedded Excalidraw image files into the page asset directory. The
 * scene keeps only a stable asset path so the Markdown file stays small.
 */
export async function persistDrawFiles(
  files: BinaryFiles,
  pageId: string,
): Promise<Record<string, unknown>> {
  const persisted: Record<string, unknown> = {};
  for (const [id, file] of Object.entries(files)) {
    if (isSavedAssetId(id)) {
      persisted[id] = {
        id,
        mimeType: file.mimeType,
        assetPath: normalizeAssetPath(id),
      };
      continue;
    }
    const parsed = dataUrlToBytes(file.dataURL);
    if (parsed) {
      try {
        const assetPath = await storage.imageSave(
          pageId,
          parsed.bytes,
          parsed.ext,
        );
        persisted[id] = {
          id,
          mimeType: file.mimeType,
          assetPath,
        };
        continue;
      } catch {
        // Fall back to the embedded data URL so the drawing is not lost.
      }
    }
    persisted[id] = file;
  }
  return persisted;
}

/**
 * Rehydrates image files saved as asset paths back into Excalidraw's binary
 * file map before the scene is mounted.
 */
export async function hydrateDrawFiles(value: unknown): Promise<BinaryFiles> {
  const files: BinaryFiles = {};
  if (!isRecord(value)) {
    return files;
  }
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) {
      continue;
    }
    if (typeof raw.dataURL === "string") {
      files[id] = raw as unknown as BinaryFileData;
      continue;
    }
    if (typeof raw.assetPath !== "string") {
      continue;
    }
    try {
      const buffer = await storage.imageRead(normalizeAssetPath(raw.assetPath));
      const mimeType =
        typeof raw.mimeType === "string" ? raw.mimeType : "image/png";
      const dataURL = await blobToDataUrl(
        new Blob([buffer], { type: mimeType }),
      );
      files[id] = {
        id: id as FileId,
        mimeType: mimeType as BinaryFileData["mimeType"],
        dataURL: dataURL as BinaryFileData["dataURL"],
        created: Date.now(),
        lastRetrieved: Date.now(),
      };
    } catch {
      // A missing image must not block opening the rest of the drawing.
    }
  }
  return files;
}

export async function saveDrawImageFile(
  pageId: string,
  file: File,
): Promise<string> {
  const ext = mimeToExtension(file.type);
  if (!ext) {
    return crypto.randomUUID();
  }
  const buffer = await file.arrayBuffer();
  return await storage.imageSave(
    pageId,
    Array.from(new Uint8Array(buffer)),
    ext,
  );
}
