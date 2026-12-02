import {
  parseMindmapPayload,
  serializeSujianPayload,
  type SujianAssetPayload,
} from "../../editor/sujian-assets";

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyWithTextarea(text);
  }
}

function copyWithTextarea(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

export function buildMindmapFence(
  file: string,
  title: string,
  extra: Record<string, unknown> = {},
): string {
  const payload = serializeSujianPayload(file, title, extra);
  const runs = payload.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 2);
  const fence = "`".repeat(longest + 1);
  return fence + "sujian:mindmap\n" + payload + "\n" + fence;
}

/**
 * Recognizes a complete `sujian:mindmap` fence pasted as plain text. The
 * file path is validated by parseMindmapPayload; malformed fences are left to
 * the default paste handler so no content is silently dropped.
 */
export function parseMindmapFenceText(text: string): SujianAssetPayload | null {
  const trimmed = text.trim();
  const match = /^(`{3,})sujian:mindmap[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/.exec(
    trimmed,
  );
  if (!match) {
    return null;
  }
  return parseMindmapPayload(match[2] ?? "");
}

