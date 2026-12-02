import { useCallback, useEffect, useState } from "react";
import { BookOpen, FileText, Folder, RotateCcw, Trash2, X } from "lucide-react";

import { Dialog } from "../../components/Dialog";
import { formatTimestamp } from "../../lib/format";
import * as storage from "../../lib/storage";
import type { TrashEntry } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";

interface TrashDialogProps {
  open: boolean;
  onClose: () => void;
  onRestored: () => void | Promise<void>;
}

type ConfirmState =
  | { kind: "purge"; entry: TrashEntry }
  | { kind: "empty" }
  | null;

function KindIcon({ entry }: { entry: TrashEntry }) {
  const iconProps = { size: 14, "aria-hidden": true } as const;
  if (entry.kind === "notebook") {
    return <BookOpen {...iconProps} />;
  }
  if (entry.kind === "section") {
    return <Folder {...iconProps} />;
  }
  return <FileText {...iconProps} />;
}

export function TrashDialog({ open, onClose, onRestored }: TrashDialogProps) {
  const [entries, setEntries] = useState<TrashEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [confirmText, setConfirmText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await storage.trashList());
    } catch (error) {
      notifyError(t("trash.loadFailed"), error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConfirm(null);
      setConfirmText("");
      void load();
    }
  }, [load, open]);

  async function restoreEntry(entry: TrashEntry): Promise<void> {
    if (entry.broken || busy) {
      return;
    }
    setBusy(true);
    try {
      const relPath = await storage.trashRestore(entry.id);
      notifySuccess(t("trash.restoreSuccess"), relPath);
      await onRestored();
      await load();
    } catch (error) {
      notifyError(t("trash.restoreFailed"), error);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAction(): Promise<void> {
    if (!confirm || busy) {
      return;
    }
    setBusy(true);
    try {
      if (confirm.kind === "empty") {
        await storage.trashEmpty();
      } else {
        await storage.trashPurge(confirm.entry.id);
      }
      notifySuccess(t("trash.purgeSuccess"));
      setConfirm(null);
      setConfirmText("");
      await load();
    } catch (error) {
      notifyError(t("trash.purgeFailed"), error);
    } finally {
      setBusy(false);
    }
  }

  const canConfirm = confirmText.trim() === t("trash.confirmWord");

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        labelledBy="trash-title"
        className="w-[min(96vw,54rem)] p-0"
      >
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div className="flex items-center gap-2">
              <Trash2 size={16} aria-hidden="true" className="text-tertiary" />
              <h2
                id="trash-title"
                className="text-sm font-semibold text-primary"
              >
                {t("trash.title")}
              </h2>
              <span className="rounded-full bg-app px-2 py-0.5 text-[10px] text-tertiary">
                {entries.length} {t("trash.countUnit")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {entries.length > 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmText("");
                    setConfirm({ kind: "empty" });
                  }}
                  className="rounded-md border border-line px-2.5 py-1 text-[11px] text-danger hover:bg-subtle disabled:opacity-50"
                >
                  {t("trash.emptyAll")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                aria-label={t("trash.close")}
                className="rounded-md p-1 text-tertiary hover:bg-subtle hover:text-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {loading && entries.length === 0 ? (
              <p className="py-8 text-center text-xs text-tertiary">
                {t("page.loading")}
              </p>
            ) : entries.length === 0 ? (
              <p className="py-8 text-center text-xs text-tertiary">
                {t("trash.empty")}
              </p>
            ) : (
              <ul className="space-y-2">
                {entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-start gap-3 rounded-lg border border-line px-3 py-2.5"
                  >
                    <span className="mt-0.5 text-tertiary">
                      <KindIcon entry={entry} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-primary">
                        {entry.broken ? t("trash.broken") : entry.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-tertiary">
                        {t("trash.originalPath")}：
                        {entry.originalRelPath || t("trash.noOriginalPath")}
                      </p>
                      {entry.deletedAt ? (
                        <p className="mt-0.5 text-[11px] text-tertiary">
                          {t("trash.deletedAt")}：
                          {formatTimestamp(entry.deletedAt)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={entry.broken || busy}
                        onClick={() => void restoreEntry(entry)}
                        className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <RotateCcw size={16} aria-hidden="true" />
                        {t("trash.restore")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmText("");
                          setConfirm({ kind: "purge", entry });
                        }}
                        className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-danger hover:bg-subtle disabled:opacity-50"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        {t("trash.purge")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Dialog>

      <Dialog
        open={!!confirm}
        onClose={() => {
          if (!busy) {
            setConfirm(null);
            setConfirmText("");
          }
        }}
        labelledBy="trash-confirm-title"
        className="w-[min(92vw,30rem)] p-6"
      >
        <h2
          id="trash-confirm-title"
          className="text-base font-semibold text-primary"
        >
          {confirm?.kind === "empty"
            ? t("trash.confirmEmptyTitle")
            : t("trash.confirmPurgeTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-secondary">
          {confirm?.kind === "empty"
            ? t("trash.confirmEmptyDesc")
            : t("trash.confirmPurgeDesc")}
        </p>
        <label className="mt-4 block text-[11px] text-tertiary">
          {t("trash.typeToConfirm")}
          <input
            autoFocus
            value={confirmText}
            onChange={(event) => setConfirmText(event.currentTarget.value)}
            className="mt-1.5 w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-xs text-primary focus:border-seal focus:outline-none"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirm(null);
              setConfirmText("");
            }}
            className="rounded-md border border-line px-3 py-1.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={!canConfirm || busy}
            onClick={() => void confirmAction()}
            className="rounded-md bg-danger px-3 py-1.5 text-xs text-on-danger hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("trash.continue")}
          </button>
        </div>
      </Dialog>
    </>
  );
}

