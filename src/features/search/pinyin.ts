import Pinyin from "tiny-pinyin";

let supported: boolean | null = null;
const cache = new Map<string, string>();

function isSupported(): boolean {
  if (supported !== null) {
    return supported;
  }
  try {
    supported = Pinyin.isSupported();
  } catch {
    supported = false;
  }
  return supported;
}

/**
 * Returns lowercase pinyin initials for a title, keeping Latin letters and
 * digits. Falls back to an empty string when the WebView lacks zh-CN collation.
 */
export function pinyinInitials(text: string): string {
  const key = text.normalize("NFC");
  const cached = cache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  if (!isSupported()) {
    cache.set(key, "");
    return "";
  }
  try {
    const initials = Pinyin.parse(key)
      .map((token) => (token.type === 2 ? token.target.charAt(0) : token.source))
      .join("")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    cache.set(key, initials);
    return initials;
  } catch {
    cache.set(key, "");
    return "";
  }
}

/** True when every character of needle appears in order in haystack. */
export function isSubsequence(haystack: string, needle: string): boolean {
  if (needle.length === 0) {
    return true;
  }
  let index = 0;
  for (const character of haystack) {
    if (character === needle[index]) {
      index += 1;
      if (index === needle.length) {
        return true;
      }
    }
  }
  return false;
}

