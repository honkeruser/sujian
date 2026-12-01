import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import type { MockNotebook } from "../../fixtures/mock-data";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";

interface SidebarProps {
  notebooks: MockNotebook[];
  currentPageId: string;
  expandedIds: ReadonlySet<string>;
  onToggleExpanded: (id: string) => void;
  onSelectPage: (pageId: string) => void;
  onNewPage: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  notebooks,
  currentPageId,
  expandedIds,
  onToggleExpanded,
  onSelectPage,
  onNewPage,
  onOpenPalette,
  onOpenSettings,
}: SidebarProps) {
  return (
    <aside
      aria-label={t("tree.notebooks")}
      className="flex h-full w-[260px] shrink-0 flex-col border-r border-line bg-surface"
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
        <div
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent font-serif text-sm text-white"
        >
          素
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight text-primary">
            {t("layout.workspaceName")}
          </p>
          <p className="mt-0.5 text-[10px] leading-tight text-tertiary">
            {t("layout.workspaceHint")}
          </p>
        </div>
        <button
          type="button"
          onClick={onNewPage}
          title={t("layout.newPage")}
          aria-label={t("layout.newPage")}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-subtle hover:text-primary"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <ul role="tree" aria-label={t("tree.notebooks")} className="space-y-0.5">
          {notebooks.map((notebook) => {
            const notebookExpanded = expandedIds.has(notebook.id);
            const pageCount = notebook.sections.reduce(
              (total, section) => total + section.pages.length,
              0,
            );
            return (
              <li
                key={notebook.id}
                role="treeitem"
                aria-level={1}
                aria-expanded={notebookExpanded}
              >
                <button
                  type="button"
                  onClick={() => onToggleExpanded(notebook.id)}
                  className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[13px] font-medium text-primary hover:bg-subtle"
                >
                  {notebookExpanded ? (
                    <ChevronDown
                      size={13}
                      className="shrink-0 text-tertiary"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronRight
                      size={13}
                      className="shrink-0 text-tertiary"
                      aria-hidden="true"
                    />
                  )}
                  <span aria-hidden="true" className="text-sm leading-none">
                    {notebook.icon}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{notebook.name}</span>
                  <span className="shrink-0 text-[10px] font-normal text-tertiary">
                    {pageCount}
                  </span>
                </button>

                {notebookExpanded ? (
                  <ul role="group" className="mt-0.5 space-y-0.5 pl-4">
                    {notebook.sections.map((section) => {
                      const sectionExpanded = expandedIds.has(section.id);
                      return (
                        <li
                          key={section.id}
                          role="treeitem"
                          aria-level={2}
                          aria-expanded={sectionExpanded}
                        >
                          <button
                            type="button"
                            onClick={() => onToggleExpanded(section.id)}
                            className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[13px] text-secondary hover:bg-subtle hover:text-primary"
                          >
                            {sectionExpanded ? (
                              <ChevronDown
                                size={12}
                                className="shrink-0 text-tertiary"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                size={12}
                                className="shrink-0 text-tertiary"
                                aria-hidden="true"
                              />
                            )}
                            <Folder
                              size={14}
                              className="shrink-0 text-tertiary"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {section.name}
                            </span>
                            <span className="shrink-0 text-[10px] text-tertiary">
                              {section.pages.length}
                            </span>
                          </button>

                          {sectionExpanded ? (
                            <ul role="group" className="mt-0.5 space-y-0.5 pl-3">
                              {section.pages.map((page) => {
                                const selected = page.id === currentPageId;
                                const title =
                                  page.title.trim() || t("page.untitled");
                                return (
                                  <li
                                    key={page.id}
                                    role="treeitem"
                                    aria-level={3}
                                    aria-selected={selected}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onSelectPage(page.id)}
                                      aria-current={selected ? "page" : undefined}
                                      className={cn(
                                        "flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[13px]",
                                        selected
                                          ? "bg-selected text-primary"
                                          : "text-secondary hover:bg-subtle hover:text-primary",
                                      )}
                                    >
                                      <FileText
                                        size={14}
                                        className={cn(
                                          "shrink-0",
                                          selected
                                            ? "text-accent"
                                            : "text-tertiary",
                                        )}
                                        aria-hidden="true"
                                      />
                                      <span className="min-w-0 flex-1 truncate">
                                        {title}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="shrink-0 space-y-1 border-t border-line p-2">
        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Search size={15} aria-hidden="true" />
          <span>{t("layout.search")}</span>
          <kbd className="ml-auto rounded border border-line bg-app px-1.5 py-0.5 text-[10px] text-tertiary">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Settings size={15} aria-hidden="true" />
          <span>{t("layout.settings")}</span>
        </button>
      </div>
    </aside>
  );
}
