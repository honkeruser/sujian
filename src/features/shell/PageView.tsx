import type { PageLocation } from "../../fixtures/mock-data";
import { formatDateMinute } from "../../lib/format";
import { t } from "../../locales/zh-CN";

interface PageViewProps {
  location: PageLocation | null;
  onTitleChange: (title: string) => void;
}

export function PageView({ location, onTitleChange }: PageViewProps) {
  if (!location) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-tertiary">
        {t("layout.noPage")}
      </div>
    );
  }

  const { page } = location;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 py-8 sm:px-8">
      <input
        value={page.title}
        onChange={(event) => onTitleChange(event.currentTarget.value)}
        aria-label={t("page.titleLabel")}
        placeholder={t("page.titlePlaceholder")}
        maxLength={120}
        spellCheck={false}
        className="w-full rounded-md border-0 bg-transparent px-0 py-0 font-serif text-[30px] font-semibold leading-tight tracking-tight text-primary caret-accent placeholder:text-tertiary"
      />

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tertiary">
        <span>
          {t("page.created")} {formatDateMinute(page.createdAt)}
        </span>
        <span>
          {t("page.updated")} {formatDateMinute(page.updatedAt)}
        </span>
      </div>

      <div className="mt-8 min-h-[420px] rounded-xl border border-dashed border-line bg-surface px-6 py-6">
        <p className="text-sm text-tertiary">{t("page.bodyPlaceholder")}</p>
        <p className="mt-1 text-xs text-tertiary">{t("page.bodyHint")}</p>
      </div>
    </div>
  );
}
