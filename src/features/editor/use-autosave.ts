import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "saved" | "saving" | "dirty" | "error";

export interface AutosaveOptions {
  getMarkdown: () => string;
  save: (body: string) => Promise<void>;
  debounceMs?: number;
  maxWaitMs?: number;
  onSaved?: () => void;
}

export interface AutosaveHandle {
  state: SaveState;
  savedAt: Date | null;
  markDirty: () => void;
  flush: () => Promise<boolean>;
}

const DEFAULT_DEBOUNCE_MS = 600;
const DEFAULT_MAX_WAIT_MS = 5000;

export function useAutosave({
  getMarkdown,
  save,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  maxWaitMs = DEFAULT_MAX_WAIT_MS,
  onSaved,
}: AutosaveOptions): AutosaveHandle {
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const getMarkdownRef = useRef(getMarkdown);
  const saveRef = useRef(save);
  const onSavedRef = useRef(onSaved);
  const dirtyRef = useRef(false);
  const mountedRef = useRef(true);
  const debounceTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const activeFlushRef = useRef<Promise<boolean> | null>(null);

  getMarkdownRef.current = getMarkdown;
  saveRef.current = save;
  onSavedRef.current = onSaved;

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimers();
    if (activeFlushRef.current) {
      return activeFlushRef.current;
    }
    if (!dirtyRef.current) {
      return true;
    }

    const task = (async (): Promise<boolean> => {
      runningRef.current = true;
      try {
        while (dirtyRef.current) {
          const body = getMarkdownRef.current();
          dirtyRef.current = false;
          if (mountedRef.current) {
            setState("saving");
          }
          try {
            await saveRef.current(body);
          } catch {
            dirtyRef.current = true;
            if (mountedRef.current) {
              setState("error");
            }
            return false;
          }
          if (mountedRef.current) {
            setSavedAt(new Date());
          }
          onSavedRef.current?.();
        }
        if (mountedRef.current) {
          setState("saved");
        }
        return true;
      } finally {
        runningRef.current = false;
      }
    })();

    activeFlushRef.current = task;
    try {
      return await task;
    } finally {
      if (activeFlushRef.current === task) {
        activeFlushRef.current = null;
      }
    }
  }, [clearTimers]);

  const schedule = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void flush();
    }, debounceMs);

    if (maxTimerRef.current === null) {
      maxTimerRef.current = window.setTimeout(() => {
        maxTimerRef.current = null;
        void flush();
      }, maxWaitMs);
    }
  }, [debounceMs, flush, maxWaitMs]);

  const markDirty = useCallback(() => {
    const wasDirty = dirtyRef.current;
    dirtyRef.current = true;
    if (!wasDirty && mountedRef.current) {
      setState("dirty");
    }
    schedule();
  }, [schedule]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimers();
      if (dirtyRef.current) {
        void flush();
      }
    };
  }, [clearTimers, flush]);

  return { state, savedAt, markDirty, flush };
}
