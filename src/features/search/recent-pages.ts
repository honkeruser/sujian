const KEY_PREFIX = "sujian.recent-pages.";
const MAX_RECENT = 10;

function keyFor(workspaceId: string): string {
  return KEY_PREFIX + workspaceId;
}

export function readRecentPages(workspaceId: string): string[] {
  try {
    const raw = window.localStorage.getItem(keyFor(workspaceId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return [];
  }
}

export function rememberRecentPage(workspaceId: string, relPath: string): void {
  if (!relPath) {
    return;
  }
  const current = readRecentPages(workspaceId);
  const next = [relPath, ...current.filter((path) => path !== relPath)].slice(
    0,
    MAX_RECENT,
  );
  try {
    window.localStorage.setItem(keyFor(workspaceId), JSON.stringify(next));
  } catch {
    // Recent pages are a convenience; storage failures must not block editing.
  }
}

