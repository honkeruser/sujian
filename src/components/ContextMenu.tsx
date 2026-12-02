import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../lib/format";

interface ContextMenuProps {
  open: boolean;
  position: { x: number; y: number } | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
}

export function ContextMenu({
  open,
  position,
  label,
  onClose,
  children,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!open || !position || !element) {
      return;
    }
    const rect = element.getBoundingClientRect();
    setOffset({
      left: Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8)),
    });
  }, [open, position]);

  useEffect(() => {
    if (!open) {
      setOffset(null);
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }
      onClose();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  if (!open || !position) {
    return null;
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      style={{
        left: offset?.left ?? position.x,
        top: offset?.top ?? position.y,
        visibility: offset ? "visible" : "hidden",
      }}
      className="fixed z-[80] w-48 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
    >
      {children}
    </div>,
    document.body,
  );
}

interface ContextMenuItemProps {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function ContextMenuItem({
  icon,
  label,
  danger = false,
  disabled = false,
  onClick,
}: ContextMenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs disabled:cursor-not-allowed disabled:opacity-40",
        danger
          ? "text-seal hover:bg-seal/10"
          : "text-secondary hover:bg-subtle hover:text-primary",
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function ContextMenuSeparator() {
  return <div className="my-1 h-px bg-line" role="separator" />;
}
