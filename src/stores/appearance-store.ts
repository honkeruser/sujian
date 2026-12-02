import { create } from "zustand";
import {
  applyAppearance,
  cacheAppearance,
  DEFAULT_APPEARANCE,
  updatedAppearance,
  type AppearanceSettings,
} from "../app/appearance";

interface AppearanceState {
  settings: AppearanceSettings;
  replace: (settings: AppearanceSettings) => void;
  update: (patch: Partial<AppearanceSettings>) => void;
}

export const useAppearanceStore = create<AppearanceState>((set, get) => ({
  settings: DEFAULT_APPEARANCE,
  replace: (settings) => {
    applyAppearance(settings);
    cacheAppearance(settings);
    set({ settings });
  },
  update: (patch) => {
    const next = updatedAppearance(get().settings, patch);
    applyAppearance(next);
    cacheAppearance(next);
    set({ settings: next });
  },
}));

