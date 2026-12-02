import { X } from "lucide-react";
import type { PageNode } from "../../lib/storage";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { HistoryPanel } from "../history/HistoryPanel";
import { OutlinePanel } from "../outline/OutlinePanel";
import type { OutlineHeading } from "../outline/outline-model";
import { PropertiesPanel } from "./PropertiesPanel";

export type InspectorTab = "outline" | "properties" | "history";

interface InspectorProps {
  page: PageNode | null;
  notebookName: string | null;
  sectionName: string | null;
  width: number;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
  onBeforeRestore: () => Promise<boolean>;
  onPageRestored: () => void | Promise<void>;
  outlineHeadings: OutlineHeading[];
  activeOutlinePos: number | null;
  onOutlineJump: (pos: number) => void;
}

export function Inspector({
  page,
  notebookName,
  sectionName,
  width,
  tab,
  onTabChange,
  onClose,
  onChanged,
  onBeforeRestore,
  onPageRestored,
  outlineHeadings,
  activeOutlinePos,
  onOutlineJump,
}: InspectorProps) {
  return (
    <aside
      aria-label={t("layout.properties")}
      style={{ width }}
      className="flex h-full shrink-0 flex-col border-l border-line bg-surface"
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
          <button
            type="button"
            role="tab"
            id="inspector-tab-history"
            aria-selected={tab === "history"}
            aria-controls="inspector-panel"
            onClick={() => onTabChange("history")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs",
              tab === "history"
                ? "bg-selected text-accent"
                : "text-secondary hover:bg-subtle hover:text-primary",
            )}
          >
            {t("layout.history")}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t("layout.closeInspector")}
          title={t("layout.closeInspector")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary hover:bg-subtle hover:text-primary"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div
        role="tabpanel"
        id="inspector-panel"
        aria-labelledby={`inspector-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto p-4"
      >
        {!page ? (
          <p className="text-xs text-tertiary">{t("inspector.noPage")}</p>
        ) : tab === "outline" ? (
          <OutlinePanel
            headings={outlineHeadings}
            activePos={activeOutlinePos}
            onJump={onOutlineJump}
          />
        ) : tab === "properties" ? (
          <PropertiesPanel
            page={page}
            notebookName={notebookName}
            sectionName={sectionName}
            onChanged={onChanged}
          />
        ) : (
          <HistoryPanel
            page={page}
            onBeforeRestore={onBeforeRestore}
            onPageRestored={onPageRestored}
          />
        )}
      </div>
    </aside>
  );
}
