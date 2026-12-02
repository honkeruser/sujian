import { describe, expect, it } from "vitest";

import { formatTimestamp } from "./format";

describe("formatTimestamp", () => {
  const now = new Date(2026, 11, 2, 18, 0, 0);

  it("formats today with only the time", () => {
    const value = new Date(2026, 11, 2, 14, 32, 0).toISOString();
    expect(formatTimestamp(value, now)).toBe("今天 14:32");
  });

  it("formats the current year with month and day", () => {
    const value = new Date(2026, 2, 5, 14, 32, 0).toISOString();
    expect(formatTimestamp(value, now)).toBe("3月5日 14:32");
  });

  it("formats an earlier year with the year included", () => {
    const value = new Date(2025, 2, 5, 14, 32, 0).toISOString();
    expect(formatTimestamp(value, now)).toBe("2025年3月5日 14:32");
  });

  it("returns the original value when the timestamp is invalid", () => {
    expect(formatTimestamp("not-a-date", now)).toBe("not-a-date");
  });
});

