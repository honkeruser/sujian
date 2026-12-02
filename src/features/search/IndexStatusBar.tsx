import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { useIndexStore } from "../../stores/index-store";

export function IndexStatusBar() {
  const status = useIndexStore((state) => state.status);
  if (!status) {
    return (
      <footer className="flex h-6 shrink-0 items-center gap-2 border-t border-line bg-surface px-3 text-[11px] text-tertiary">
        <span className="h-1.5 w-1.5 rounded-full bg-tertiary" aria-hidden="true" />
        {t("search.indexPreparing")}
      </footer>
    );
  }

  const ready = status.state === "ready";
  const rebuilding = status.state === "rebuilding";
  const progress =
    rebuilding && status.total > 0
      ? Math.min(100, Math.round((status.done / status.total) * 100))
      : 0;

  return (
    <footer
      role="status"
      aria-live="polite"
      className="flex h-6 shrink-0 items-center gap-2 border-t border-line bg-surface px-3 text-[11px] text-tertiary"
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          ready ? "bg-moss" : rebuilding ? "bg-accent" : "bg-danger",
        )}
      />
      <span>
        {ready
          ? t("search.indexReady") + " · " + status.pageCount + " " + t("search.indexPages")
          : rebuilding
            ? t("search.indexRebuilding") +
              (status.total > 0 ? " " + status.done + "/" + status.total : "")
            : t("search.indexUnavailable")}
      </span>
      {rebuilding ? (
        <span className="h-1 w-20 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: progress + "%" }}
          />
        </span>
      ) : null}
      {!ready ? (
        <span className="text-[10px] text-tertiary">{t("search.indexSearchPaused")}</span>
      ) : null}
    </footer>
  );
}

