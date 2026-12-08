import { useCallback, useEffect, useRef, useState } from "react";
import * as storage from "../../lib/storage";
import {
  parseAnnotationDocument,
  serializePages,
  type PdfAnnotationPages,
} from "./pdf-model";

export type PdfSaveStatus = "idle" | "loading" | "saved" | "dirty" | "saving" | "error";

interface StoreState {
  pages: PdfAnnotationPages;
  loaded: boolean;
  revision: number;
  past: PdfAnnotationPages[];
  future: PdfAnnotationPages[];
  status: PdfSaveStatus;
  error: string | null;
  savedAt: string | null;
}

const EMPTY_STATE: StoreState = {
  pages: {},
  loaded: false,
  revision: 0,
  past: [],
  future: [],
  status: "idle",
  error: null,
  savedAt: null,
};

const HISTORY_LIMIT = 60;

export interface PdfAnnotationStore {
  pages: PdfAnnotationPages;
  loaded: boolean;
  status: PdfSaveStatus;
  error: string | null;
  savedAt: string | null;
  canUndo: boolean;
  canRedo: boolean;
  commit: (pages: PdfAnnotationPages) => void;
  undo: () => void;
  redo: () => void;
  flush: () => Promise<void>;
  retry: () => void;
}

export function usePdfAnnotations(relPath: string, sha256: string): PdfAnnotationStore {
  const [state, setState] = useState<StoreState>(EMPTY_STATE);
  const stateRef = useRef(state);
  const savedRevisionRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const relPathRef = useRef(relPath);
  const shaRef = useRef(sha256);
  stateRef.current = state;
  relPathRef.current = relPath;
  shaRef.current = sha256;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState(EMPTY_STATE);
    savedRevisionRef.current = 0;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    storage
      .pdfAnnotationsLoad(relPath)
      .then((file) => {
        if (cancelled) {
          return;
        }
        const parsed = file ? parseAnnotationDocument(file.data) : null;
        setState({
          pages: parsed?.pages ?? {},
          loaded: true,
          revision: 0,
          past: [],
          future: [],
          status: "saved",
          error: null,
          savedAt: parsed?.updated ?? file?.updated ?? null,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setState({
          pages: {},
          loaded: true,
          revision: 0,
          past: [],
          future: [],
          status: "error",
          error: error instanceof Error ? error.message : "读取批注失败",
          savedAt: null,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [relPath]);

  const saveSnapshot = useCallback((revision: number): Promise<void> => {
    const pages = stateRef.current.pages;
    const document = serializePages(pages, shaRef.current);
    const target = relPathRef.current;
    setState((current) => ({ ...current, status: "saving", error: null }));
    const task = chainRef.current.then(async () => {
      try {
        const saved = await storage.pdfAnnotationsSave(target, document);
        if (!mountedRef.current) {
          return;
        }
        savedRevisionRef.current = revision;
        setState((current) => ({
          ...current,
          status: current.revision === revision ? "saved" : "dirty",
          error: null,
          savedAt: saved.updated,
        }));
      } catch (error: unknown) {
        if (!mountedRef.current) {
          return;
        }
        setState((current) => ({
          ...current,
          status: "error",
          error: error instanceof Error ? error.message : "保存批注失败",
        }));
      }
    });
    chainRef.current = task.catch(() => undefined);
    return task;
  }, []);

  useEffect(() => {
    if (!state.loaded || state.revision === 0) {
      return;
    }
    if (state.status === "saving" || state.status === "error") {
      return;
    }
    if (state.revision === savedRevisionRef.current) {
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    const revision = state.revision;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void saveSnapshot(revision);
    }, 700);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [state.loaded, state.revision, state.status, saveSnapshot]);

  const commit = useCallback((pages: PdfAnnotationPages) => {
    setState((current) => {
      if (!current.loaded) {
        return current;
      }
      return {
        ...current,
        pages,
        past: [...current.past.slice(-(HISTORY_LIMIT - 1)), current.pages],
        future: [],
        revision: current.revision + 1,
        status: "dirty",
        error: null,
      };
    });
  }, []);

  const undo = useCallback(() => {
    setState((current) => {
      const previous = current.past[current.past.length - 1];
      if (!previous) {
        return current;
      }
      return {
        ...current,
        pages: previous,
        past: current.past.slice(0, -1),
        future: [current.pages, ...current.future].slice(0, HISTORY_LIMIT),
        revision: current.revision + 1,
        status: "dirty",
        error: null,
      };
    });
  }, []);

  const redo = useCallback(() => {
    setState((current) => {
      const next = current.future[0];
      if (!next) {
        return current;
      }
      return {
        ...current,
        pages: next,
        past: [...current.past.slice(-(HISTORY_LIMIT - 1)), current.pages],
        future: current.future.slice(1),
        revision: current.revision + 1,
        status: "dirty",
        error: null,
      };
    });
  }, []);

  const flush = useCallback(async () => {
    if (!state.loaded) {
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (state.revision === savedRevisionRef.current) {
      await chainRef.current;
      return;
    }
    await saveSnapshot(state.revision);
    await chainRef.current;
  }, [saveSnapshot, state.loaded, state.revision]);

  const retry = useCallback(() => {
    setState((current) => ({ ...current, status: "dirty", error: null }));
    if (state.revision !== savedRevisionRef.current) {
      void saveSnapshot(state.revision);
    }
  }, [saveSnapshot, state.revision]);

  return {
    pages: state.pages,
    loaded: state.loaded,
    status: state.status,
    error: state.error,
    savedAt: state.savedAt,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    commit,
    undo,
    redo,
    flush,
    retry,
  };
}

