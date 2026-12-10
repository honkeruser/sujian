import { useEffect, useRef, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Files,
  MoreHorizontal,
  PanelLeft,
  Search,
  Settings as SettingsIcon,
  Trash2,
} from "lucide-react";
import { THEME_OPTIONS } from "../app/appearance";
import { cn } from "../lib/format";
import { t } from "../locales/zh-CN";
import { useAppearanceStore } from "../stores/appearance-store";

interface MoreMenuProps {
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  pageListOpen: boolean;
  onTogglePageList: () => void;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
}

export function MoreMenu({
  inspectorOpen,
  onToggleInspector,
  pageListOpen,
  onTogglePageList,
  onOpenSearch,
  onOpenPalette,
  onOpenTrash,
  onOpenSettings,
}: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = useAppearanceStore((state) => state.settings.theme);
  const updateAppearance = useAppearanceStore((state) => state.update);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-secondary hover:bg-subtle hover:text-primary"
      >
        <MoreHorizontal size={16} aria-hidden="true" />
        <span className="max-[900px]:hidden">{t("layout.more")}</span>
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t("layout.more")}
          className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
        >
          <p className="px-2.5 pb-1 pt-1 text-[11px] text-tertiary">
            {t("more.appearance")}
          </p>
          {THEME_OPTIONS.map((option) => {
            const active = option.value === theme;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  updateAppearance({ theme: option.value });
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs",
                  active
                    ? "bg-selected text-accent"
                    : "text-secondary hover:bg-subtle hover:text-primary",
                )}
              >
                <span className="flex w-4 justify-center">
                  {active ? <Check size={16} aria-hidden="true" /> : null}
                </span>
                <span>{t(option.labelKey)}</span>
              </button>
            );
          })}

          <div className="my-1 h-px bg-line" />

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onTogglePageList)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <PanelLeft size={16} aria-hidden="true" />
            <span>
              {pageListOpen
                ? t("more.hidePageList")
                : t("more.showPageList")}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onOpenSearch)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <Search size={16} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {t("layout.search")}
            </span>
            <span className="shrink-0 text-[10px] text-tertiary">
              Ctrl Shift F
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onOpenPalette)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <Files size={16} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {t("layout.quickSwitch")}
            </span>
            <span className="shrink-0 text-[10px] text-tertiary">Ctrl K</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onOpenTrash)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <Trash2 size={16} aria-hidden="true" />
            <span>{t("trash.title")}</span>
          </button>

          <div className="my-1 h-px bg-line" />

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onToggleInspector)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            {inspectorOpen ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <Eye size={16} aria-hidden="true" />
            )}
            <span>
              {inspectorOpen
                ? t("more.hideInspector")
                : t("more.showInspector")}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onOpenSettings)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <SettingsIcon size={16} aria-hidden="true" />
            <span>{t("more.settings")}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
