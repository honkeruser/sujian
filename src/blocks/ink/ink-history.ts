import type { InkItem } from "./ink-model";

export const INK_HISTORY_LIMIT = 80;

export interface InkHistoryState {
  items: InkItem[];
  past: InkItem[][];
  future: InkItem[][];
}

export const INITIAL_INK_HISTORY: InkHistoryState = {
  items: [],
  past: [],
  future: [],
};

export type InkHistoryAction =
  | { type: "load"; items: InkItem[] }
  | { type: "begin" }
  | { type: "update"; items: InkItem[] }
  | { type: "commit"; items: InkItem[] }
  | { type: "undo" }
  | { type: "redo" };

function pushPast(past: InkItem[][], items: InkItem[]): InkItem[][] {
  return [...past, items].slice(-INK_HISTORY_LIMIT);
}

/**
 * 墨迹的撤销栈独立于正文编辑器。
 *
 * begin + update 用于一次连续拖动（擦除、移动）：拖动开始时记录一次快照，
 * 期间只替换当前结果，不会为每个 pointermove 生成一步撤销。
 */
export function inkHistoryReducer(
  state: InkHistoryState,
  action: InkHistoryAction,
): InkHistoryState {
  switch (action.type) {
    case "load":
      return { items: action.items, past: [], future: [] };
    case "begin":
      return {
        items: state.items,
        past: pushPast(state.past, state.items),
        future: [],
      };
    case "update":
      if (action.items === state.items) {
        return state;
      }
      return { ...state, items: action.items };
    case "commit":
      if (action.items === state.items) {
        return state;
      }
      return {
        items: action.items,
        past: pushPast(state.past, state.items),
        future: [],
      };
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) {
        return state;
      }
      return {
        items: previous,
        past: state.past.slice(0, -1),
        future: [state.items, ...state.future].slice(0, INK_HISTORY_LIMIT),
      };
    }
    case "redo": {
      const next = state.future[0];
      if (!next) {
        return state;
      }
      return {
        items: next,
        past: pushPast(state.past, state.items),
        future: state.future.slice(1),
      };
    }
    default:
      return state;
  }
}

