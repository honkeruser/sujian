import { describe, expect, it } from "vitest";

import {
  createInkId,
  parseInkDocument,
  serializeInkDocument,
  type InkItem,
  type InkShape,
  type InkStroke,
} from "../src/blocks/ink/ink-model";
import {
  findErasedIds,
  hitItem,
  lassoSelect,
  translateItem,
} from "../src/blocks/ink/ink-geometry";
import {
  INITIAL_INK_HISTORY,
  inkHistoryReducer,
  type InkHistoryState,
} from "../src/blocks/ink/ink-history";

function stroke(points: [number, number, number][]): InkStroke {
  return {
    id: createInkId("s"),
    type: "stroke",
    tool: "pen",
    color: "blue",
    size: 3,
    points,
  };
}

function shape(kind: InkShape["shape"], x1: number, y1: number, x2: number, y2: number): InkShape {
  return {
    id: createInkId("sh"),
    type: "shape",
    shape: kind,
    color: "red",
    size: 2,
    x1,
    y1,
    x2,
    y2,
  };
}

describe("ink document", () => {
  it("round-trips strokes and shapes", () => {
    const items: InkItem[] = [
      stroke([[10, 20, 0.5], [12.34, 21.98, 0.7]]),
      shape("arrow", 4, 5, 40, 50),
    ];
    const document = serializeInkDocument(items);
    const parsed = parseInkDocument(document);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ type: "stroke", color: "blue", tool: "pen" });
    expect(parsed[1]).toMatchObject({ type: "shape", shape: "arrow", color: "red" });
    const points = (parsed[0] as InkStroke).points;
    expect(points[1]).toEqual([12.3, 22, 0.7]);
  });

  it("skips invalid entries and repairs duplicate ids", () => {
    const parsed = parseInkDocument({
      version: 1,
      items: [
        { id: "same", type: "stroke", tool: "pen", points: [[0, 0, 1]] },
        { id: "same", type: "stroke", tool: "pen", points: [[10, 10, 1]] },
        { type: "stroke", points: [] },
        { type: "shape", shape: "unknown", x1: 0, y1: 0, x2: 1, y2: 1 },
        "not an object",
        { type: "shape", shape: "line", x1: 1, y1: 2, x2: 3, y2: 4 },
      ],
    });
    expect(parsed).toHaveLength(3);
    expect(parsed[0]?.id).not.toBe(parsed[1]?.id);
  });

  it("keeps legacy hex colors and falls back for unknown colors", () => {
    const parsed = parseInkDocument([
      { type: "stroke", color: "#123456", points: [[0, 0, 1]] },
      { type: "stroke", color: "chartreuse", points: [[1, 1, 1]] },
    ]);
    expect((parsed[0] as InkStroke).color).toBe("#123456");
    expect((parsed[1] as InkStroke).color).toBe("ink");
  });
});

describe("ink geometry", () => {
  it("hit-tests a stroke with tolerance", () => {
    const item = stroke([[0, 0, 0.5], [100, 0, 0.5]]);
    expect(hitItem(item, 50, 1, 2)).toBe(true);
    expect(hitItem(item, 50, 20, 2)).toBe(false);
  });

  it("erases only the strokes touched by the eraser", () => {
    const first = stroke([[0, 0, 0.5], [10, 10, 0.5]]);
    const second = stroke([[100, 100, 0.5], [120, 120, 0.5]]);
    const erased = findErasedIds([first, second], 5, 5, 4);
    expect([...erased]).toEqual([first.id]);
  });

  it("lasso-selects items inside the polygon", () => {
    const inside = stroke([[30, 30, 0.5], [60, 60, 0.5]]);
    const outside = stroke([[300, 300, 0.5], [320, 320, 0.5]]);
    const polygon = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const selected = lassoSelect([inside, outside], polygon);
    expect(selected.has(inside.id)).toBe(true);
    expect(selected.has(outside.id)).toBe(false);
  });

  it("translates every point of a stroke", () => {
    const item = stroke([[1, 2, 0.5], [3, 4, 0.5]]);
    const moved = translateItem(item, 10, -5) as InkStroke;
    expect(moved.points).toEqual([[11, -3, 0.5], [13, -1, 0.5]]);
    expect(item.points[0]).toEqual([1, 2, 0.5]);
  });
});

describe("ink history", () => {
  const one = stroke([[0, 0, 0.5]]);
  const two = stroke([[10, 10, 0.5]]);

  function run(actions: Parameters<typeof inkHistoryReducer>[1][], start: InkHistoryState = INITIAL_INK_HISTORY) {
    return actions.reduce(inkHistoryReducer, start);
  }

  it("undoes and redoes a commit", () => {
    const committed = run([{ type: "commit", items: [one] }]);
    expect(committed.items).toEqual([one]);
    const undone = inkHistoryReducer(committed, { type: "undo" });
    expect(undone.items).toEqual([]);
    const redone = inkHistoryReducer(undone, { type: "redo" });
    expect(redone.items).toEqual([one]);
  });

  it("treats begin + update as one undo step", () => {
    const start = run([{ type: "commit", items: [one] }]);
    const dragging = run(
      [
        { type: "begin" },
        { type: "update", items: [two] },
        { type: "update", items: [two, one] },
      ],
      start,
    );
    expect(dragging.past).toHaveLength(2);
    const undone = inkHistoryReducer(dragging, { type: "undo" });
    expect(undone.items).toEqual([one]);
  });

  it("caps the undo stack", () => {
    let state: InkHistoryState = INITIAL_INK_HISTORY;
    for (let index = 0; index < 120; index += 1) {
      state = inkHistoryReducer(state, {
        type: "commit",
        items: [index % 2 === 0 ? one : two],
      });
    }
    expect(state.past.length).toBeLessThanOrEqual(80);
  });
});

