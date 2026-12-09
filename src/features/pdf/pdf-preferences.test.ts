import { describe, expect, it } from "vitest";
import {
  DEFAULT_PDF_READING_PREFERENCES,
  parsePdfReadingPreferences,
  readPdfReadingPreferences,
  writePdfReadingPreferences,
} from "./pdf-preferences";

describe("PDF 阅读偏好", () => {
  it("默认关闭自动专注和手动布局", () => {
    expect(parsePdfReadingPreferences(null)).toEqual(
      DEFAULT_PDF_READING_PREFERENCES,
    );
    expect(parsePdfReadingPreferences("not json")).toEqual(
      DEFAULT_PDF_READING_PREFERENCES,
    );
  });

  it("只接受布尔值", () => {
    expect(
      parsePdfReadingPreferences(
        JSON.stringify({ autoFocus: true, manualLayout: "yes" }),
      ),
    ).toEqual({ autoFocus: true, manualLayout: false });
  });

  it("写入后可读回", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    writePdfReadingPreferences(
      { autoFocus: true, manualLayout: true },
      storage,
    );
    expect(readPdfReadingPreferences(storage)).toEqual({
      autoFocus: true,
      manualLayout: true,
    });
  });
});
