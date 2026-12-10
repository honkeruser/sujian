import { describe, expect, it } from "vitest";

import {
  WHEEL_ZOOM_MAX,
  WHEEL_ZOOM_MIN,
  normalizeWheelZoom,
  wheelZoomStep,
} from "./wheel-zoom";

describe("wheelZoomStep", () => {
  it("zooms in when the wheel scrolls up", () => {
    expect(wheelZoomStep(1, -100)).toBeGreaterThan(1);
  });

  it("zooms out when the wheel scrolls down", () => {
    expect(wheelZoomStep(1, 100)).toBeLessThan(1);
  });

  it("keeps the current zoom for an empty delta", () => {
    expect(wheelZoomStep(1.25, 0)).toBe(1.25);
  });

  it("clamps to the supported range", () => {
    expect(wheelZoomStep(1, -10000)).toBe(WHEEL_ZOOM_MAX);
    expect(wheelZoomStep(1, 10000)).toBe(WHEEL_ZOOM_MIN);
  });

  it("accumulates small trackpad deltas", () => {
    let zoom = 1;
    for (let step = 0; step < 20; step += 1) {
      zoom = wheelZoomStep(zoom, -4);
    }
    expect(zoom).toBeGreaterThan(1.1);
  });

  it("falls back to 100% for an invalid starting zoom", () => {
    expect(wheelZoomStep(Number.NaN, -100)).toBe(1);
  });
});

describe("normalizeWheelZoom", () => {
  it("rounds to three decimals", () => {
    expect(normalizeWheelZoom(1.23456)).toBe(1.235);
  });

  it("clamps out-of-range values", () => {
    expect(normalizeWheelZoom(9)).toBe(WHEEL_ZOOM_MAX);
    expect(normalizeWheelZoom(0.1)).toBe(WHEEL_ZOOM_MIN);
  });
});
