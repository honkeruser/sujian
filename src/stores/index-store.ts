import { create } from "zustand";

import * as storage from "../lib/storage";
import type { IndexStatusView } from "../lib/storage";

interface IndexStore {
  status: IndexStatusView | null;
  tags: string[];
  refreshStatus: () => Promise<void>;
  refreshTags: () => Promise<void>;
  applyStatus: (status: IndexStatusView) => void;
  clear: () => void;
}

export const useIndexStore = create<IndexStore>()((set) => ({
  status: null,
  tags: [],

  refreshStatus: async () => {
    try {
      const status = await storage.indexStatus();
      set({ status });
    } catch {
      set({
        status: {
          state: "unavailable",
          done: 0,
          total: 0,
          pageCount: 0,
          message: null,
        },
      });
    }
  },

  refreshTags: async () => {
    try {
      set({ tags: await storage.indexTags() });
    } catch {
      set({ tags: [] });
    }
  },

  applyStatus: (status) => {
    set({ status });
  },

  clear: () => {
    set({ status: null, tags: [] });
  },
}));

