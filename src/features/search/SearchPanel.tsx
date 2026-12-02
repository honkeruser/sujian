import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Loader2, Search, X } from "lucide-react";

import { Dialog } from "../../components/Dialog";
import { cn, formatTimestamp } from "../../lib/format";
import * as storage from "../../lib/storage";
import {
  isStorageError,
  type SearchHit,
  type SearchResult,
} from "../../lib/storage";
import { errorMessage, t } from "../../locales/zh-CN";
import { useIndexStore } from "../../stores/index-store";
import { useTreeStore } from "../../stores/tree-store";
import { highlightTerms, splitSnippet } from "./highlight";

const INPUT_DEBOUNCE_MS = 100;
const PAGE_SIZE = 50;

interface SearchPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenHit: (hit: SearchHit, term: string) => void;
}

function pageLocation(relPath: string): string {
  const segments = relPath.split("/").filter((segment) => segment.length > 0);
  return segments.slice(0, -1).join(" / ");
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = highlightTerms(text, query);
  return (
    <>
      {segments.map((segment, index) =>
        segment.marked ? (
          <mark key={index} className="sujian-hit-mark">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

function Snippet({ excerpt }: { excerpt: string }) {
  const segments = splitSnippet(excerpt);
  return (
    <>
      {segments.map((segment, index) =>
        segment.marked ? (
          <mark key={index} className="sujian-hit-mark">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export function SearchPanel({ open, onClose, onOpenHit }: SearchPanelProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useIndexStore((state) => state.status);
  const tags = useIndexStore((state) => state.tags);
  const refreshStatus = useIndexStore((state) => state.refreshStatus);
  const refreshTags = useIndexStore((state) => state.refreshTags);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [notebook, setNotebook] = useState("");
  const [section, setSection] = useState("");
  const [tag, setTag] = useState("");
  const [titleOnly, setTitleOnly] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeKeyRef = useRef("");

  const ready = status?.state === "ready";
  const trimmedQuery = query.trim();

  const sectionOptions = useMemo(() => {
    if (notebook) {
      const target = notebooks.find((item) => item.relPath === notebook);
      return (target?.sections ?? []).map((item) => ({
        value: item.relPath,
        label: item.name,
      }));
    }
    const options: Array<{ value: string; label: string }> = [];
    for (const item of notebooks) {
      for (const child of item.sections) {
        options.push({ value: child.relPath, label: item.name + " / " + child.name });
      }
    }
    return options;
  }, [notebook, notebooks]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setSelected(0);
    setRefreshToken((value) => value + 1);
    void refreshStatus();
    void refreshTags();
    inputRef.current?.focus();
  }, [open, refreshStatus, refreshTags]);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (trimmedQuery.length === 0) {
      setHits([]);
      setTotal(0);
      setError(null);
      setSearching(false);
      return;
    }
    if (!ready) {
      setHits([]);
      setTotal(0);
      setError(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    activeKeyRef.current = [
      trimmedQuery,
      notebook,
      section,
      tag,
      titleOnly ? "title" : "all",
    ].join("\u0000");
    setSearching(true);
    setError(null);
    const timer = window.setTimeout(() => {
      void storage
        .search(trimmedQuery, {
          limit: PAGE_SIZE,
          offset: 0,
          filters: {
            notebook: notebook || null,
            section: section || null,
            tag: tag || null,
            titleOnly,
          },
        })
        .then((result: SearchResult) => {
          if (cancelled) {
            return;
          }
          setHits(result.hits);
          setTotal(result.total);
          setSelected(0);
        })
        .catch((cause: unknown) => {
          if (cancelled) {
            return;
          }
          setHits([]);
          setTotal(0);
          setError(
            isStorageError(cause)
              ? errorMessage(cause.code)
              : t("search.error"),
          );
        })
        .finally(() => {
          if (!cancelled) {
            setSearching(false);
          }
        });
    }, INPUT_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [notebook, open, ready, refreshToken, section, tag, titleOnly, trimmedQuery]);

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(
      "[data-hit-index='" + selected + "']",
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const openHit = useCallback(
    (hit: SearchHit) => {
      onOpenHit(hit, trimmedQuery);
    },
    [onOpenHit, trimmedQuery],
  );

  const loadMore = useCallback(async () => {
    if (!ready || searching || trimmedQuery.length === 0) {
      return;
    }
    setSearching(true);
    const key = activeKeyRef.current;
    try {
      const result = await storage.search(trimmedQuery, {
        limit: PAGE_SIZE,
        offset: hits.length,
        filters: {
          notebook: notebook || null,
          section: section || null,
          tag: tag || null,
          titleOnly,
        },
      });
      if (key !== activeKeyRef.current) {
        return;
      }
      setHits((current) => [...current, ...result.hits]);
      setTotal(result.total);
    } catch (cause: unknown) {
      setError(
        isStorageError(cause) ? errorMessage(cause.code) : t("search.error"),
      );
    } finally {
      setSearching(false);
    }
  }, [
    hits.length,
    notebook,
    ready,
    searching,
    section,
    tag,
    titleOnly,
    trimmedQuery,
  ]);

  function handleNotebookChange(value: string) {
    setNotebook(value);
    setSection("");
    setSelected(0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((current) => Math.min(current + 1, Math.max(0, hits.length - 1)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === "Enter") {
      const hit = hits[selected];
      if (hit) {
        event.preventDefault();
        openHit(hit);
      }
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="global-search-title"
      align="top"
      className="max-w-[760px] overflow-hidden"
    >
      <h2 id="global-search-title" className="sr-only">
        {t("search.title")}
      </h2>

      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Search size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setSelected(0);
          }}
          onKeyDown={handleKeyDown}
          autoFocus
          aria-label={t("search.placeholder")}
          placeholder={t("search.placeholder")}
          className="min-w-0 flex-1 bg-transparent text-sm text-primary placeholder:text-tertiary"
        />
        {searching ? (
          <Loader2
            size={16}
            className="shrink-0 animate-spin text-tertiary"
            aria-label={t("search.loading")}
          />
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("search.close")}
          title={t("search.close")}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-subtle hover:text-primary"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-xs">
        <select
          value={notebook}
          onChange={(event) => handleNotebookChange(event.currentTarget.value)}
          aria-label={t("search.filterNotebook")}
          className="max-w-[180px] rounded-md border border-line bg-app px-2 py-1 text-xs text-secondary"
        >
          <option value="">{t("search.allNotebooks")}</option>
          {notebooks.map((item) => (
            <option key={item.relPath} value={item.relPath}>
              {item.name}
            </option>
          ))}
        </select>
        <select
          value={section}
          onChange={(event) => {
            setSection(event.currentTarget.value);
            setSelected(0);
          }}
          aria-label={t("search.filterSection")}
          className="max-w-[220px] rounded-md border border-line bg-app px-2 py-1 text-xs text-secondary"
        >
          <option value="">{t("search.allSections")}</option>
          {sectionOptions.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <select
          value={tag}
          onChange={(event) => {
            setTag(event.currentTarget.value);
            setSelected(0);
          }}
          aria-label={t("search.filterTag")}
          className="max-w-[160px] rounded-md border border-line bg-app px-2 py-1 text-xs text-secondary"
        >
          <option value="">{t("search.allTags")}</option>
          {tags.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-pressed={titleOnly}
          onClick={() => {
            setTitleOnly((current) => !current);
            setSelected(0);
          }}
          className={cn(
            "rounded-md border px-2 py-1",
            titleOnly
              ? "border-accent bg-selected text-accent"
              : "border-line text-secondary hover:bg-subtle hover:text-primary",
          )}
        >
          {t("search.titleOnly")}
        </button>
      </div>

      {!ready ? (
        <p className="border-b border-line bg-app px-4 py-2 text-xs text-tertiary">
          {status === null
            ? t("search.indexPreparing")
            : status.state === "rebuilding"
              ? t("search.rebuildingBanner") +
                (status.total > 0 ? " " + status.done + "/" + status.total : "")
              : t("search.unavailableBanner")}
        </p>
      ) : null}

      <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
        {trimmedQuery.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <p className="text-sm text-secondary">{t("search.emptyQuery")}</p>
            <p className="mt-1 text-xs text-tertiary">{t("search.emptyQueryHint")}</p>
          </div>
        ) : error ? (
          <p className="px-3 py-10 text-center text-sm text-danger">{error}</p>
        ) : !searching && hits.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <p className="text-sm text-secondary">{t("search.noResults")}</p>
            <p className="mt-1 text-xs text-tertiary">{t("search.noResultsHint")}</p>
          </div>
        ) : (
          <div role="listbox" aria-label={t("search.results")}>
            {hits.map((hit, index) => (
              <button
                key={hit.id + hit.relPath}
                type="button"
                role="option"
                aria-selected={index === selected}
                data-hit-index={index}
                onMouseEnter={() => setSelected(index)}
                onClick={() => openHit(hit)}
                className={cn(
                  "mb-1 flex w-full flex-col rounded-lg px-3 py-2 text-left",
                  index === selected
                    ? "bg-selected"
                    : "hover:bg-subtle",
                )}
              >
                <span className="flex w-full items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-primary">
                    <HighlightedText text={hit.title} query={trimmedQuery} />
                  </span>
                  <span className="shrink-0 text-[10px] text-tertiary">
                    {formatTimestamp(hit.updated)}
                  </span>
                </span>
                <span className="mt-0.5 w-full truncate text-[11px] text-tertiary">
                  {pageLocation(hit.relPath)}
                </span>
                {hit.excerpt.trim().length > 0 ? (
                  <span className="mt-1 line-clamp-2 w-full text-xs leading-relaxed text-secondary">
                    <Snippet excerpt={hit.excerpt} />
                  </span>
                ) : null}
              </button>
            ))}
            {hits.length < total ? (
              <button
                type="button"
                onClick={() => {
                  void loadMore();
                }}
                disabled={searching}
                className="mx-auto my-2 block rounded-md px-3 py-1.5 text-xs text-accent hover:bg-subtle disabled:cursor-not-allowed disabled:text-tertiary"
              >
                {searching ? t("search.loading") : t("search.loadMore")}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[11px] text-tertiary">
        <span>
          {trimmedQuery.length > 0 && total > 0
            ? t("search.resultCount") +
              " " +
              total +
              " " +
              t("search.resultCountUnit")
            : t("search.chineseHint")}
        </span>
        <span>{t("search.openHint")}</span>
      </div>
    </Dialog>
  );
}

