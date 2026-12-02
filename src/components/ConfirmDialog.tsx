import { useId } from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { t } from "../locales/zh-CN";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const titleId = useId();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="max-w-[420px] p-5"
    >
      <h2 id={titleId} className="text-base font-semibold text-primary">
        {title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-secondary">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button size="sm" variant="ghost" autoFocus onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button size="sm" variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
