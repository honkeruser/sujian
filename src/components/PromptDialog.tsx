import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { t } from "../locales/zh-CN";

interface PromptDialogProps {
  open: boolean;
  title: string;
  description?: string;
  label: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel: string;
  maxLength?: number;
  onConfirm: (value: string) => void;
  onClose: () => void;
}

export function PromptDialog({
  open,
  title,
  description,
  label,
  initialValue,
  placeholder,
  confirmLabel,
  maxLength = 80,
  onConfirm,
  onClose,
}: PromptDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (!open) {
      return;
    }
    setValue(initialValue);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialValue, open]);

  const trimmed = value.trim();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      align="top"
      className="max-w-[420px] p-5"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed.length === 0) {
            return;
          }
          onConfirm(trimmed);
        }}
      >
        <h2 id={titleId} className="text-base font-semibold text-primary">
          {title}
        </h2>
        {description ? (
          <p id={descriptionId} className="mt-1.5 text-xs leading-5 text-tertiary">
            {description}
          </p>
        ) : null}
        <label
          htmlFor={inputId}
          className="mt-4 block text-[11px] font-medium text-secondary"
        >
          {label}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          value={value}
          maxLength={maxLength}
          spellCheck={false}
          placeholder={placeholder}
          onChange={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.nativeEvent.isComposing) {
              event.preventDefault();
            }
          }}
          aria-describedby={description ? descriptionId : undefined}
          className="mt-1.5 h-9 w-full rounded-lg border border-line bg-app px-3 text-sm text-primary outline-none transition-colors placeholder:text-tertiary focus:border-seal/60 focus:ring-2 focus:ring-seal/15"
        />
        <div className="mt-5 flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={trimmed.length === 0}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
