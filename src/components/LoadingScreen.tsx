import { BrandMark } from "./BrandMark";
import { t } from "../locales/zh-CN";

export function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper">
      <div className="flex flex-col items-center gap-4">
        <BrandMark size="lg" />
        <div
          className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-seal"
          aria-hidden="true"
        />
        <div className="text-center">
          <p className="text-sm font-medium text-ink">{t("loading.title")}</p>
          <p className="mt-1 text-xs text-muted">{t("loading.desc")}</p>
        </div>
      </div>
    </div>
  );
}

