const SUJIAN_PREFIX = ".sujian/";
const MINDMAP_FILE_PATTERN =
  /^assets\/[A-Za-z0-9_-]{1,64}\/mindmap-[A-Za-z0-9]+\.json$/;
const DRAW_FILE_PATTERN =
  /^assets\/[A-Za-z0-9_-]{1,64}\/draw-[A-Za-z0-9]+\.excalidraw$/;

export interface SujianAssetPayload {
  file: string;
  title: string;
  extra: Record<string, unknown>;
}

export function sujianExtra(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Fence paths are relative to `.sujian/`; legacy cards wrote the full
 * workspace path, so accept both spellings and normalize them.
 */
export function normalizeSujianAssetFile(raw: string): string {
  const slashed = raw.trim().replace(/\\/g, "/");
  return slashed.startsWith(SUJIAN_PREFIX)
    ? slashed.slice(SUJIAN_PREFIX.length)
    : slashed;
}

export function isMindmapAssetFile(file: string): boolean {
  return MINDMAP_FILE_PATTERN.test(file);
}

export function isDrawAssetFile(file: string): boolean {
  return DRAW_FILE_PATTERN.test(file);
}

/**
 * Parses the single-line JSON payload of a `sujian:mindmap` fence. Returns
 * null for malformed JSON or a path that could escape the assets folder, so
 * the fence can degrade to a normal code block instead of losing content.
 */
export function parseSujianPayload(content: string): SujianAssetPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(content.trim());
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.file !== "string") {
    return null;
  }
  const extra: Record<string, unknown> = Object.create(null);
  for (const [key, item] of Object.entries(record)) {
    if (key !== "file" && key !== "title") {
      extra[key] = item;
    }
  }
  return {
    file: normalizeSujianAssetFile(record.file),
    title: typeof record.title === "string" ? record.title : "",
    extra,
  };
}

export function parseMindmapPayload(
  content: string,
): SujianAssetPayload | null {
  const payload = parseSujianPayload(content);
  if (!payload || !isMindmapAssetFile(payload.file)) {
    return null;
  }
  return payload;
}

export function parseDrawPayload(content: string): SujianAssetPayload | null {
  const payload = parseSujianPayload(content);
  if (!payload || !isDrawAssetFile(payload.file)) {
    return null;
  }
  return payload;
}

/**
 * Writes the fixed file/title keys first, then any unknown keys in
 * alphabetical order so a roundtrip never loses forward-compatible data.
 */
export function serializeSujianPayload(
  file: string,
  title: string,
  extra: Record<string, unknown> = {},
): string {
  const payload: Record<string, unknown> = Object.create(null);
  payload.file = file;
  payload.title = title;
  for (const key of Object.keys(extra).sort()) {
    if (key !== "file" && key !== "title") {
      payload[key] = extra[key];
    }
  }
  return JSON.stringify(payload);
}

