import { useEffect } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "../lib/format";
import { t } from "../locales/zh-CN";
import {
  useToastStore,
  type ToastItem,
  type ToastTone,
} from "../stores/toast-store";

const toneClasses: Record<ToastTone, string> = {
  error: "border-seal/30 bg-surface text-ink",
  success: "border-moss/30 bg-surface text-ink",
  info: "border-line bg-surface text-ink",
};

const toneIconClasses: Record<ToastTone, string> = {
  error: "text-seal",
  success: "text-moss",
  info: "text-muted",
};

function ToastCard({ item }: { item: ToastItem }) {
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(item.id), 5200);
    return () => window.clearTimeout(timer);
  }, [dismiss, item.id]);

  const Icon =
    item.tone === "error"
      ? AlertCircle
      : item.tone === "success"
        ? CheckCircle2
        : Info;

  return (
    <div
      role="status"
      className={cn(
        "pointer-events-auto flex w-[320px] items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-[var(--shadow-menu)]",
        toneClasses[item.tone],
      )}
    >
      <Icon
        size={16}
        className={cn("mt-0.5 shrink-0", toneIconClasses[item.tone])}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium leading-5">{item.title}</p>
        {item.detail ? (
          <p className="mt-0.5 break-words text-[11px] leading-5 text-secondary">
            {item.detail}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => dismiss(item.id)}
        aria-label={t("toast.dismiss")}
        className="rounded p-0.5 text-tertiary hover:bg-subtle hover:text-primary"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toaster() {
  const items = useToastStore((state) => state.items);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col items-end gap-2">
      {items.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
