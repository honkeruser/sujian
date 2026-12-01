import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { t } from "../locales/zh-CN";
import { Dialog } from "./Dialog";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) {
      setQuery("");
    }
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="command-palette-title"
      align="top"
      className="max-w-[620px]"
    >
      <h2 id="command-palette-title" className="sr-only">
        {t("commandPalette.title")}
      </h2>
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Search
          size={17}
          className="shrink-0 text-tertiary"
          aria-hidden="true"
        />
        <input
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          autoFocus
          aria-label={t("commandPalette.placeholder")}
          placeholder={t("commandPalette.placeholder")}
          className="min-w-0 flex-1 bg-transparent text-sm text-primary placeholder:text-tertiary"
        />
        <kbd className="shrink-0 rounded border border-line bg-app px-1.5 py-0.5 text-[10px] text-tertiary">
          Esc
        </kbd>
      </div>
      <p className="px-4 py-3 text-xs text-tertiary">
        {t("commandPalette.hint")}
      </p>
    </Dialog>
  );
}
