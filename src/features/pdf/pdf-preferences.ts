/**
 * PDF 阅读偏好。
 *
 * 这些是全局设置，不写入工作区，也不随文档变化：
 * - autoFocus：开始手写时自动进入批注专注；
 * - manualLayout：保持手动布局，关闭窗口变窄时的自动让位；
 * - inlineNumbers：在标注末尾显示小序号；
 * - pageNumbers：在页面右侧显示编号列；
 * - leaderLines：标签连线的显示方式。
 */

export type PdfLeaderLines = "hover" | "always" | "off";

export interface PdfReadingPreferences {
  autoFocus: boolean;
  manualLayout: boolean;
  inlineNumbers: boolean;
  pageNumbers: boolean;
  leaderLines: PdfLeaderLines;
}

export const DEFAULT_PDF_READING_PREFERENCES: PdfReadingPreferences = {
  autoFocus: false,
  manualLayout: false,
  inlineNumbers: true,
  pageNumbers: true,
  leaderLines: "hover",
};

const STORAGE_KEY = "sujian.pdf.reading";

interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): PreferenceStorage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parsePdfReadingPreferences(
  raw: string | null,
): PdfReadingPreferences {
  if (!raw) {
    return { ...DEFAULT_PDF_READING_PREFERENCES };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { ...DEFAULT_PDF_READING_PREFERENCES };
    }
    const candidate = parsed as Record<string, unknown>;
    return {
      autoFocus: candidate.autoFocus === true,
      manualLayout: candidate.manualLayout === true,
      inlineNumbers: candidate.inlineNumbers !== false,
      pageNumbers: candidate.pageNumbers !== false,
      leaderLines:
        candidate.leaderLines === "always" || candidate.leaderLines === "off"
          ? candidate.leaderLines
          : "hover",
    };
  } catch {
    return { ...DEFAULT_PDF_READING_PREFERENCES };
  }
}

export function readPdfReadingPreferences(
  storage: PreferenceStorage | null = defaultStorage(),
): PdfReadingPreferences {
  if (!storage) {
    return { ...DEFAULT_PDF_READING_PREFERENCES };
  }
  try {
    return parsePdfReadingPreferences(storage.getItem(STORAGE_KEY));
  } catch {
    return { ...DEFAULT_PDF_READING_PREFERENCES };
  }
}

export function writePdfReadingPreferences(
  preferences: PdfReadingPreferences,
  storage: PreferenceStorage | null = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        autoFocus: preferences.autoFocus === true,
        manualLayout: preferences.manualLayout === true,
        inlineNumbers: preferences.inlineNumbers !== false,
        pageNumbers: preferences.pageNumbers !== false,
        leaderLines: preferences.leaderLines,
      }),
    );
  } catch {
    // 偏好写入失败不影响阅读，下一次修改会再试。
  }
}
