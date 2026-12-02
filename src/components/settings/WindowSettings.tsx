import { useEffect, useState } from "react";

import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError } from "../../stores/toast-store";

export function WindowSettings() {
  const [minimize, setMinimize] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void storage
      .appSettingsGet()
      .then((settings) => {
        if (!cancelled) {
          setMinimize(settings.minimizeToTray);
          setLoaded(true);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoaded(true);
          notifyError(t("settings.trayLoadFailed"), error);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(next: boolean) {
    setMinimize(next);
    setBusy(true);
    try {
      const settings = await storage.appSettingsUpdate({ minimizeToTray: next });
      setMinimize(settings.minimizeToTray);
    } catch (error) {
      setMinimize(!next);
      notifyError(t("settings.traySaveFailed"), error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="settings-window">
      <h3 id="settings-window" className="settings-section-title">
        {t("settings.window")}
      </h3>
      <label className="settings-row mt-2 flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-xs text-secondary">
            {t("settings.minimizeToTray")}
          </span>
          <span className="mt-1 block text-[11px] leading-5 text-tertiary">
            {t("settings.minimizeToTrayDesc")}
          </span>
        </span>
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0 cursor-pointer"
          style={{ accentColor: "var(--accent)" }}
          checked={minimize}
          disabled={!loaded || busy}
          onChange={(event) => void toggle(event.target.checked)}
        />
      </label>
    </section>
  );
}
