import { useCallback, useEffect, useMemo, useState } from "react";
import MarkdownIt from "markdown-it";
import { GitCompare, RotateCcw, X } from "lucide-react";

import { Dialog } from "../../components/Dialog";
import { cn, formatTimestamp } from "../../lib/format";
import { onPageSaved } from "../../lib/page-events";
import * as storage from "../../lib/storage";
import type { HistoryEntry, HistoryPreview, PageNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import { DiffView } from "./DiffView";

interface HistoryPanelProps {
  page: PageNode;
  onBeforeRestore: () => Promise<boolean>;
  onPageRestored: () => void | Promise<void>;
}

interface DiffState {
  leftLabel: string;
  rightLabel: string;
  leftText: string;
  rightText: string;
}

const markdown = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: false,
});

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function HistoryPanel({
  page,
  onBeforeRestore,
  onPageRestored,
}: HistoryPanelProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<HistoryPreview | null>(null);
  const [previewEntry, setPreviewEntry] = useState<HistoryEntry | null>(null);
  const [diff, setDiff] = useState<DiffState | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState<HistoryEntry | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [snapshotting, setSnapshotting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await storage.historyList(page.id));
    } catch (error) {
      notifyError(t("history.loadFailed"), error);
    } finally {
      setLoading(false);
    }
  }, [page.id]);

  useEffect(() => {
    setSelected([]);
    setPreview(null);
    setPreviewEntry(null);
    setDiff(null);
    void load();
  }, [load]);

  useEffect(
    () =>
      onPageSaved((relPath) => {
        if (relPath === page.relPath) {
          void load();
        }
      }),
    [load, page.relPath],
  );

  const previewHtml = useMemo(
    () => (preview ? markdown.render(preview.body) : ""),
    [preview],
  );

  async function createSnapshot(): Promise<void> {
    setSnapshotting(true);
    try {
      const entry = await storage.historySnapshotCreate(page.relPath);
      await load();
      notifySuccess(
        entry ? t("history.snapshotCreated") : t("history.snapshotUnchanged"),
      );
    } catch (error) {
      notifyError(t("history.snapshotFailed"), error);
    } finally {
      setSnapshotting(false);
    }
  }

  async function openPreview(entry: HistoryEntry): Promise<void> {
    try {
      setPreview(await storage.historyRead(page.id, entry.versionId));
      setPreviewEntry(entry);
    } catch (error) {
      notifyError(t("history.loadFailed"), error);
    }
  }

  function toggleSelected(versionId: string): void {
    setSelected((current) => {
      if (current.includes(versionId)) {
        return current.filter((value) => value !== versionId);
      }
      return [...current.slice(-1), versionId];
    });
  }

  async function openDiff(): Promise<void> {
    if (selected.length === 0 || diffLoading) {
      return;
    }
    const chosen = selected
      .map((versionId) =>
        entries.find((entry) => entry.versionId === versionId),
      )
      .filter((entry): entry is HistoryEntry => !!entry);
    if (chosen.length === 0) {
      return;
    }
    setDiffLoading(true);
    try {
      if (chosen.length === 1) {
        const entry = chosen[0];
        if (!entry) {
          return;
        }
        const [version, current] = await Promise.all([
          storage.historyRead(page.id, entry.versionId),
          storage.pageRead(page.relPath),
        ]);
        setDiff({
          leftLabel: t("history.currentVersion"),
          leftText: current.body,
          rightLabel: formatTimestamp(entry.createdAt),
          rightText: version.body,
        });
        return;
      }
      const sorted = [...chosen].sort(
        (left, right) =>
          new Date(left.createdAt).getTime() -
          new Date(right.createdAt).getTime(),
      );
      const older = sorted[0];
      const newer = sorted[1];
      if (!older || !newer) {
        return;
      }
      const [left, right] = await Promise.all([
        storage.historyRead(page.id, older.versionId),
        storage.historyRead(page.id, newer.versionId),
      ]);
      setDiff({
        leftLabel: formatTimestamp(older.createdAt),
        leftText: left.body,
        rightLabel: formatTimestamp(newer.createdAt),
        rightText: right.body,
      });
    } catch (error) {
      notifyError(t("history.loadFailed"), error);
    } finally {
      setDiffLoading(false);
    }
  }

  async function restoreVersion(entry: HistoryEntry): Promise<void> {
    setRestoring(true);
    try {
      const saved = await onBeforeRestore();
      if (!saved) {
        return;
      }
      await storage.historyRestore(page.relPath, entry.versionId);
      notifySuccess(t("history.restored"));
      setConfirmRestore(null);
      setPreview(null);
      setPreviewEntry(null);
      await onPageRestored();
      await load();
    } catch (error) {
      notifyError(t("history.restoreFailed"), error);
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] text-tertiary">{t("history.title")}</h3>
        <button
          type="button"
          disabled={snapshotting}
          onClick={() => void createSnapshot()}
          className="rounded-md border border-line px-2 py-1 text-[11px] text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("history.createSnapshot")}
        </button>
      </div>
      <p className="mt-1 text-[11px] leading-4 text-tertiary">
        {t("history.compareHint")}
      </p>
      <button
        type="button"
        disabled={selected.length === 0 || diffLoading}
        onClick={() => void openDiff()}
        className="mt-2 flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
      >
        <GitCompare size={16} aria-hidden="true" />
        {t("history.compare")}
        {selected.length > 0 ? ` (${selected.length})` : null}
      </button>

      {loading && entries.length === 0 ? (
        <p className="mt-3 text-xs text-tertiary">{t("page.loading")}</p>
      ) : entries.length === 0 ? (
        <div className="mt-3">
          <p className="text-xs text-tertiary">{t("history.empty")}</p>
          <p className="mt-1 text-[11px] leading-4 text-tertiary">
            {t("history.emptyHint")}
          </p>
        </div>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {entries.map((entry) => {
            const isSelected = selected.includes(entry.versionId);
            return (
              <li
                key={entry.versionId}
                className={cn(
                  "flex items-start gap-2 rounded-md border px-2 py-1.5",
                  isSelected
                    ? "border-seal/40 bg-selected"
                    : "border-line hover:bg-subtle",
                )}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleSelected(entry.versionId)}
                  aria-label={t("history.select")}
                  className="mt-0.5 h-3 w-3 accent-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => void openPreview(entry)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-xs text-primary">
                    {formatTimestamp(entry.createdAt)}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-tertiary">
                    {entry.wordCount} {t("history.words")} ·{" "}
                    {formatSize(entry.sizeBytes)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestore(entry)}
                  aria-label={t("history.restore")}
                  title={t("history.restore")}
                  className="mt-0.5 rounded p-0.5 text-tertiary hover:bg-surface hover:text-primary"
                >
                  <RotateCcw size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={!!preview}
        onClose={() => {
          setPreview(null);
          setPreviewEntry(null);
        }}
        labelledBy="history-preview-title"
        className="w-[min(96vw,56rem)] p-6"
      >
        {preview ? (
          <div>
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div className="min-w-0">
                <h2
                  id="history-preview-title"
                  className="truncate font-serif text-lg font-semibold text-primary"
                >
                  {preview.title || page.title}
                </h2>
                <p className="mt-1 text-xs text-tertiary">
                  {formatTimestamp(preview.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setPreviewEntry(null);
                }}
                aria-label={t("common.close")}
                className="rounded-md p-1 text-tertiary hover:bg-subtle hover:text-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto py-4">
              <div
                className="sujian-editor history-preview"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setPreviewEntry(null);
                }}
                className="rounded-md border border-line px-3 py-1.5 text-xs text-secondary hover:bg-subtle hover:text-primary"
              >
                {t("common.close")}
              </button>
              <button
                type="button"
                disabled={!previewEntry}
                onClick={() => {
                  if (previewEntry) {
                    setConfirmRestore(previewEntry);
                    setPreview(null);
                    setPreviewEntry(null);
                  }
                }}
                className="rounded-md bg-accent px-3 py-1.5 text-xs text-on-accent hover:bg-accent-strong disabled:opacity-50"
              >
                {t("history.restore")}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!diff}
        onClose={() => setDiff(null)}
        labelledBy="history-diff-title"
        className="w-[min(98vw,80rem)] p-0"
      >
        {diff ? (
          <div className="flex max-h-[85vh] flex-col">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2
                id="history-diff-title"
                className="text-sm font-semibold text-primary"
              >
                {t("history.diffTitle")}
              </h2>
              <button
                type="button"
                onClick={() => setDiff(null)}
                aria-label={t("common.close")}
                className="rounded-md p-1 text-tertiary hover:bg-subtle hover:text-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <DiffView
              leftLabel={diff.leftLabel}
              rightLabel={diff.rightLabel}
              leftText={diff.leftText}
              rightText={diff.rightText}
            />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!confirmRestore}
        onClose={() => {
          if (!restoring) {
            setConfirmRestore(null);
          }
        }}
        labelledBy="history-restore-title"
        className="w-[min(92vw,30rem)] p-6"
      >
        <h2
          id="history-restore-title"
          className="text-base font-semibold text-primary"
        >
          {t("history.restoreTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-secondary">
          {t("history.restoreDesc")}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={restoring}
            onClick={() => setConfirmRestore(null)}
            className="rounded-md border border-line px-3 py-1.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={restoring || !confirmRestore}
            onClick={() => {
              if (confirmRestore) {
                void restoreVersion(confirmRestore);
              }
            }}
            className="rounded-md bg-accent px-3 py-1.5 text-xs text-on-accent hover:bg-accent-strong disabled:opacity-50"
          >
            {t("history.restoreConfirm")}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

