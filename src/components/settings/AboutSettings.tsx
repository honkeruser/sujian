import { useEffect, useState } from "react";
import { FolderOpen, RefreshCw, ShieldAlert } from "lucide-react";

import { Button } from "../Button";
import * as storage from "../../lib/storage";
import type { AppInfo } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";
import { notifyError } from "../../stores/toast-store";

function PathRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr] gap-2 py-1">
      <dt className="text-tertiary">{label}</dt>
      <dd className="break-all text-secondary" title={value ?? undefined}>
        {value ?? t("settings.aboutUnavailable")}
      </dd>
    </div>
  );
}

export function AboutSettings() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    void storage
      .appInfo()
      .then((value) => {
        if (!cancelled) {
          setInfo(value);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          notifyError(t("settings.aboutLoadFailed"), error);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
    <section aria-labelledby="settings-about">
      <h3 id="settings-about" className="settings-section-title">
        {t("settings.about")}
      </h3>
      <div className="mt-2 rounded-lg border border-line bg-surface-2 px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-primary">
            {info?.name ?? t("app.name")}
          </span>
          <span className="font-mono text-[11px] text-tertiary">
            v{info?.version ?? "1.0.0"}
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-5 text-secondary">
          {t("settings.aboutDesc")}
        </p>
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-tertiary">
          <ShieldAlert size={13} aria-hidden="true" />
          <span>{t("settings.aboutUnsigned")}</span>
        </div>
        <dl className="mt-3 text-[11px]">
          <PathRow label={t("settings.aboutVersion")} value={info?.version ?? null} />
          <PathRow label={t("settings.aboutIdentifier")} value={info?.identifier ?? null} />
          <PathRow label={t("settings.aboutLicense")} value={info?.license ?? null} />
          <PathRow label={t("settings.aboutWorkspace")} value={info?.workspacePath ?? null} />
          <PathRow label={t("settings.aboutDataDir")} value={info?.dataDir ?? null} />
          <PathRow label={t("settings.aboutLogDir")} value={info?.logDir ?? null} />
          <PathRow label={t("settings.aboutConfigDir")} value={info?.configDir ?? null} />
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<FolderOpen size={14} aria-hidden="true" />}
            onClick={() => void openData()}
          >
            {t("settings.openDataDir")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<FolderOpen size={14} aria-hidden="true" />}
            onClick={() => void openLogs()}
          >
            {t("settings.openLogDir")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled
            title={t("settings.aboutUpdateDisabled")}
            leadingIcon={<RefreshCw size={14} aria-hidden="true" />}
          >
            {t("settings.aboutCheckUpdate")}
          </Button>
        </div>
        <p className="mt-2 text-[11px] leading-5 text-tertiary">
          {t("settings.aboutUpdateNote")}
        </p>
      </div>
    </section>
  );
}
