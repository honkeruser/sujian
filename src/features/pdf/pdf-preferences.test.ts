import { describe, expect, it } from "vitest";
import {
  DEFAULT_PDF_READING_PREFERENCES,
  parsePdfReadingPreferences,
  readPdfReadingPreferences,
  writePdfReadingPreferences,
} from "./pdf-preferences";

describe("PDF 阅读偏好", () => {
  it("默认关闭自动专注和手动布局，并显示编号、悬停显示连线", () => {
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
    ).toEqual({
      autoFocus: true,
      manualLayout: false,
      inlineNumbers: true,
      pageNumbers: true,
      leaderLines: "hover",
    });
  });

  it("编号默认开启，非法连线方式回退为悬停", () => {
    expect(
      parsePdfReadingPreferences(
        JSON.stringify({
          inlineNumbers: false,
          pageNumbers: "yes",
          leaderLines: "sometimes",
        }),
      ),
    ).toEqual({
      autoFocus: false,
      manualLayout: false,
      inlineNumbers: false,
      pageNumbers: true,
      leaderLines: "hover",
    });

    expect(
      parsePdfReadingPreferences(JSON.stringify({ leaderLines: "always" }))
        .leaderLines,
    ).toBe("always");
    expect(
      parsePdfReadingPreferences(JSON.stringify({ leaderLines: "off" }))
        .leaderLines,
    ).toBe("off");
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
      {
        autoFocus: true,
        manualLayout: true,
        inlineNumbers: false,
        pageNumbers: true,
        leaderLines: "always",
      },
      storage,
    );
    expect(readPdfReadingPreferences(storage)).toEqual({
      autoFocus: true,
      manualLayout: true,
      inlineNumbers: false,
      pageNumbers: true,
      leaderLines: "always",
    });
  });
});
