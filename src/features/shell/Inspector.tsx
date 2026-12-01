import { X } from "lucide-react";
import type { MockOutlineItem, PageLocation } from "../../fixtures/mock-data";
import { cn, formatDateMinute } from "../../lib/format";
import { t } from "../../locales/zh-CN";

export type InspectorTab = "outline" | "properties";

interface InspectorProps {
  location: PageLocation | null;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
}

function outlineItemClass(level: MockOutlineItem["level"]): string {
  switch (level) {
    case 1:
      return "text-[13px] font-medium text-primary";
    case 2:
      return "pl-3 text-[13px] text-secondary";
    case 3:
      return "pl-6 text-xs text-tertiary";
  }
}

export function Inspector({
  location,
  tab,
  onTabChange,
  onClose,
}: InspectorProps) {
  const page = location?.page;

  return (
    <aside
      aria-label={t("layout.properties")}
      className="flex h-full w-[280px] shrink-0 flex-col border-l border-line bg-surface"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-3 pr-2">
        <div
          role="tablist"
          aria-label={t("layout.properties")}
          className="flex items-center gap-1"
        >
          <button
            type="button"
            role="tab"
            id="inspector-tab-outline"
            aria-selected={tab === "outline"}
            aria-controls="inspector-panel"
            onClick={() => onTabChange("outline")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs",
              tab === "outline"
                ? "bg-selected text-accent"
                : "text-secondary hover:bg-subtle hover:text-primary",
            )}
          >
            {t("layout.outline")}
          </button>
          <button
            type="button"
            role="tab"
            id="inspector-tab-properties"
            aria-selected={tab === "properties"}
            aria-controls="inspector-panel"
            onClick={() => onTabChange("properties")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs",
              tab === "properties"
                ? "bg-selected text-accent"
                : "text-secondary hover:bg-subtle hover:text-primary",
            )}
          >
            {t("layout.properties")}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t("layout.closeInspector")}
          title={t("layout.closeInspector")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary hover:bg-subtle hover:text-primary"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div
        role="tabpanel"
        id="inspector-panel"
        aria-labelledby={
          tab === "outline"
            ? "inspector-tab-outline"
            : "inspector-tab-properties"
        }
        className="min-h-0 flex-1 overflow-y-auto p-4"
      >
        {!page || !location ? (
          <p className="text-xs text-tertiary">{t("inspector.noPage")}</p>
        ) : tab === "outline" ? (
          page.outline.length === 0 ? (
            <p className="text-xs text-tertiary">
              {t("inspector.emptyOutline")}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {page.outline.map((item) => (
                <li
                  key={item.level + ":" + item.text}
                  className={cn("break-words leading-5", outlineItemClass(item.level))}
                >
                  {item.text}
                </li>
              ))}
            </ul>
          )
        ) : (
          <div>
            <dl className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-xs text-tertiary">
                  {t("inspector.notebook")}
                </dt>
                <dd className="text-right text-xs text-secondary">
                  {location.notebook.name}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-xs text-tertiary">
                  {t("inspector.section")}
                </dt>
                <dd className="text-right text-xs text-secondary">
                  {location.section.name}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-xs text-tertiary">
                  {t("inspector.created")}
                </dt>
                <dd className="text-right text-xs text-secondary">
                  {formatDateMinute(page.createdAt)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-xs text-tertiary">
                  {t("inspector.updated")}
                </dt>
                <dd className="text-right text-xs text-secondary">
                  {formatDateMinute(page.updatedAt)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0 text-xs text-tertiary">
                  {t("inspector.words")}
                </dt>
                <dd className="text-right text-xs text-secondary">
                  {page.wordCount.toLocaleString("zh-CN")} 字
                </dd>
              </div>
            </dl>

            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-[11px] text-tertiary">
                {t("inspector.tags")}
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {page.tags.length === 0 ? (
                  <span className="text-xs text-tertiary">
                    {t("inspector.noTags")}
                  </span>
                ) : (
                  page.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-subtle px-1.5 py-0.5 text-[11px] text-secondary"
                    >
                      {tag}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
