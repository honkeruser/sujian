import { useState } from "react";
import { AlertTriangle, Archive, FolderOpen, RotateCcw } from "lucide-react";
import { confirm, open } from "@tauri-apps/plugin-dialog";

import { Button } from "../Button";
import { flushRegisteredChanges } from "../../lib/app-lifecycle";
import * as storage from "../../lib/storage";
import type { WorkspaceInfo } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";

interface StorageSettingsProps {
  onWorkspaceRestored: (workspace: WorkspaceInfo) => void;
}

export function StorageSettings({ onWorkspaceRestored }: StorageSettingsProps) {
  const [busy, setBusy] = useState<"export" | "restore" | null>(null);

  async function exportBackup() {
    if (busy) {
      return;
    }
    setBusy("export");
    try {
      if (!(await flushRegisteredChanges())) {
        return;
      }
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("settings.backupChooseFolder"),
      });
      if (typeof selected !== "string") {
        return;
      }
      const archive = await storage.backupExport(selected);
      notifySuccess(t("settings.backupSuccess"), archive);
    } catch (error) {
      notifyError(t("settings.backupFailed"), error);
    } finally {
      setBusy(null);
    }
  }

  async function restoreBackup() {
    if (busy) {
      return;
    }
    setBusy("restore");
    try {
      if (!(await flushRegisteredChanges())) {
        return;
      }
      const archive = await open({
        directory: false,
        multiple: false,
        title: t("settings.restoreChooseZip"),
        filters: [{ name: t("settings.restoreZipFilter"), extensions: ["zip"] }],
      });
      if (typeof archive !== "string") {
        return;
      }
      const target = await open({
        directory: true,
        multiple: false,
        title: t("settings.restoreChooseFolder"),
      });
      if (typeof target !== "string") {
        return;
      }
      const approved = await confirm(t("settings.restoreConfirmDesc"), {
        title: t("settings.restoreConfirmTitle"),
        kind: "warning",
        okLabel: t("settings.restoreConfirm"),
        cancelLabel: t("common.cancel"),
      });
      if (!approved) {
        return;
      }
      const workspace = await storage.backupRestore(archive, target);
      notifySuccess(t("settings.restoreSuccess"), workspace.path);
      onWorkspaceRestored(workspace);
    } catch (error) {
      notifyError(t("settings.restoreFailed"), error);
    } finally {
      setBusy(null);
    }
  }

  async function openData() {
    try {
      await storage.openDataDir();
    } catch (error) {
      notifyError(t("settings.openDataFailed"), error);
    }
  }

  async function openLogs() {
    try {
      await storage.openLogDir();
    } catch (error) {
      notifyError(t("settings.openLogFailed"), error);
    }
  }

  return (
    <section aria-labelledby="settings-storage">
      <h3 id="settings-storage" className="settings-section-title">
        {t("settings.storage")}
      </h3>
      <p className="mt-1 text-[11px] leading-5 text-tertiary">
        {t("settings.storageDesc")}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          leadingIcon={<Archive size={14} aria-hidden="true" />}
          disabled={busy !== null}
          onClick={() => void exportBackup()}
        >
          {busy === "export"
            ? t("settings.backupRunning")
            : t("settings.backupExport")}
        </Button>
        <Button
          size="sm"
          leadingIcon={<RotateCcw size={14} aria-hidden="true" />}
          disabled={busy !== null}
          onClick={() => void restoreBackup()}
        >
          {busy === "restore"
            ? t("settings.restoreRunning")
            : t("settings.backupRestore")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<FolderOpen size={14} aria-hidden="true" />}
          disabled={busy !== null}
          onClick={() => void openData()}
        >
          {t("settings.openDataDir")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<FolderOpen size={14} aria-hidden="true" />}
          disabled={busy !== null}
          onClick={() => void openLogs()}
        >
          {t("settings.openLogDir")}
        </Button>
      </div>

      <div className="mt-3 flex gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-[11px] leading-5 text-tertiary">
        <AlertTriangle
          size={14}
          className="mt-0.5 shrink-0 text-seal"
          aria-hidden="true"
        />
        <span>{t("settings.restoreWarning")}</span>
      </div>
    </section>
  );
}
