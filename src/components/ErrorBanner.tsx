import { AlertTriangle, X } from "lucide-react";
import type { AppError } from "../lib/ipc/types";
import { t } from "../locales/zh-CN";

interface ErrorBannerProps {
  error: AppError;
  onDismiss?: () => void;
}

export function ErrorBanner({ error, onDismiss }: ErrorBannerProps) {
  const detailParts = [error.code, error.message];
  if (error.path) {
    detailParts.push(error.path);
  }

  return (
    <div
      role="alert"
      className="rounded-xl border border-seal/25 bg-seal/5 p-4"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          size={18}
          className="mt-0.5 shrink-0 text-seal"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-seal-dark">
            {t("error.title")}
          </p>
          <p className="mt-1 text-sm leading-6 text-ink/80">
            {error.userMessage}
          </p>
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer select-none">
              {t("error.detailToggle")}
            </summary>
            <p className="mt-1 break-all font-mono leading-5">
              {detailParts.join(" · ")}
            </p>
          </details>
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t("error.dismiss")}
            className="rounded-md p-1 text-muted transition-colors hover:bg-seal/10 hover:text-seal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40"
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

