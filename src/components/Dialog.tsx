import { useEffect, type ReactNode } from "react";
import { cn } from "../lib/format";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  className?: string;
  align?: "top" | "center";
}

export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
  className,
  align = "center",
}: DialogProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="presentation"
      className={cn(
        "fixed inset-0 z-50 flex justify-center bg-[var(--overlay)] px-4",
        align === "top" ? "items-start pt-[14vh]" : "items-center",
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={cn(
          "max-h-[85vh] w-full overflow-y-auto rounded-xl border border-line bg-surface shadow-[var(--shadow-dialog)]",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
