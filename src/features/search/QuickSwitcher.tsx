import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDownUp, Clock3, Files, Search } from "lucide-react";

import { Dialog } from "../../components/Dialog";
import { cn, formatTimestamp } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { highlightTerms } from "./highlight";
import {
  flattenPages,
  rankPages,
  type SearchablePage,
} from "./page-search";
import { readRecentPages } from "./recent-pages";

interface QuickSwitcherProps {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  onOpenPage: (relPath: string) => void;
}

interface QuickGroup {
  key: string;
  label: string;
  items: SearchablePage[];
}

function HighlightedTitle({ text, query }: { text: string; query: string }) {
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

export function QuickSwitcher({
  open,
  workspaceId,
  onClose,
  onOpenPage,
}: QuickSwitcherProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const pages = useMemo(() => flattenPages(notebooks), [notebooks]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery("");
    setSelected(0);
    setRecentPaths(readRecentPages(workspaceId));
    inputRef.current?.focus();
  }, [open, workspaceId]);

  const groups = useMemo<QuickGroup[]>(() => {
    const trimmed = query.trim();
    if (trimmed.length > 0) {
      return [
        {
          key: "results",
          label: t("quickSwitch.results"),
          items: rankPages(pages, trimmed, 30),
        },
      ];
    }

    const byPath = new Map(pages.map((page) => [page.relPath, page]));
    const recent: SearchablePage[] = [];
    for (const path of recentPaths) {
      const page = byPath.get(path);
      if (page) {
        recent.push(page);
      }
    }
    const modified = [...pages]
      .sort((left, right) => right.updated.localeCompare(left.updated))
      .slice(0, 10);
    const next: QuickGroup[] = [];
    if (recent.length > 0) {
      next.push({
        key: "recent",
        label: t("quickSwitch.recent"),
        items: recent.slice(0, 10),
      });
    }
    next.push({
      key: "modified",
      label: t("quickSwitch.modified"),
      items: modified,
    });
    return next;
  }, [pages, query, recentPaths]);

  const flatItems = useMemo(
    () => groups.flatMap((group) => group.items),
    [groups],
  );

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(
      "[data-quick-index='" + selected + "']",
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((current) =>
        Math.min(current + 1, Math.max(0, flatItems.length - 1)),
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === "Enter") {
      const page = flatItems[selected];
      if (page) {
        event.preventDefault();
        onOpenPage(page.relPath);
      }
    }
  }

  let runningIndex = -1;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="quick-switcher-title"
      align="top"
      className="max-w-[640px] overflow-hidden"
    >
      <h2 id="quick-switcher-title" className="sr-only">
        {t("quickSwitch.title")}
      </h2>
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Search size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          autoFocus
          aria-label={t("quickSwitch.placeholder")}
          placeholder={t("quickSwitch.placeholder")}
          className="min-w-0 flex-1 bg-transparent text-sm text-primary placeholder:text-tertiary"
        />
        <kbd className="shrink-0 rounded border border-line bg-app px-1.5 py-0.5 text-[10px] text-tertiary">
          Ctrl K
        </kbd>
      </div>

      <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
        {pages.length === 0 ? (
          <p className="px-3 py-10 text-center text-sm text-tertiary">
            {t("quickSwitch.noPages")}
          </p>
        ) : flatItems.length === 0 ? (
          <p className="px-3 py-10 text-center text-sm text-tertiary">
            {t("quickSwitch.empty")}
          </p>
        ) : (
          groups.map((group) =>
            group.items.length === 0 ? null : (
              <section key={group.key} aria-label={group.label}>
                <div className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide text-tertiary">
                  {group.key === "recent" ? (
                    <Clock3 size={16} aria-hidden="true" />
                  ) : group.key === "modified" ? (
                    <ArrowDownUp size={16} aria-hidden="true" />
                  ) : (
                    <Files size={16} aria-hidden="true" />
                  )}
                  {group.label}
                </div>
                {group.items.map((page) => {
                  runningIndex += 1;
                  const index = runningIndex;
                  return (
                    <button
                      key={group.key + "-" + page.relPath}
                      type="button"
                      role="option"
                      aria-selected={index === selected}
                      data-quick-index={index}
                      onMouseEnter={() => setSelected(index)}
                      onClick={() => onOpenPage(page.relPath)}
                      className={cn(
                        "mb-0.5 flex w-full flex-col rounded-lg px-3 py-2 text-left",
                        index === selected ? "bg-selected" : "hover:bg-subtle",
                      )}
                    >
                      <span className="flex w-full items-baseline gap-3">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-primary">
                          <HighlightedTitle text={page.title} query={query} />
                        </span>
                        <span className="shrink-0 text-[10px] text-tertiary">
                          {formatTimestamp(page.updated)}
                        </span>
                      </span>
                      <span className="mt-0.5 w-full truncate text-[11px] text-tertiary">
                        {page.pathLabel}
                      </span>
                    </button>
                  );
                })}
              </section>
            ),
          )
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[11px] text-tertiary">
        <span>{t("quickSwitch.hint")}</span>
        <kbd className="rounded border border-line bg-app px-1.5 py-0.5 text-[10px]">
          Esc
        </kbd>
      </div>
    </Dialog>
  );
}

