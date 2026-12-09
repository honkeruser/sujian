import { create } from "zustand";
import { toAppError } from "../lib/errors";

export type ToastTone = "error" | "success" | "info";

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail: string | null;
}

interface ToastStore {
  items: ToastItem[];
  push: (item: Omit<ToastItem, "id">) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

let nextId = 1;

export const useToastStore = create<ToastStore>()((set) => ({
  items: [],
  push: (item) => {
    const id = nextId;
    nextId += 1;
    set((state) => ({ items: [...state.items.slice(-3), { ...item, id }] }));
    return id;
  },
  dismiss: (id) => {
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
  },
  clear: () => set({ items: [] }),
}));

export function notifyError(
  title: string,
  error: unknown,
  detail?: string,
): void {
  const appError = toAppError(error);
  useToastStore.getState().push({
    tone: "error",
    title,
    detail: detail ?? appError.userMessage + "（" + appError.code + "）",
  });
}

export function notifySuccess(title: string, detail?: string): void {
  useToastStore.getState().push({
    tone: "success",
    title,
    detail: detail ?? null,
  });
}

export function notifyInfo(title: string, detail?: string): void {
  useToastStore.getState().push({
    tone: "info",
    title,
    detail: detail ?? null,
  });
}
