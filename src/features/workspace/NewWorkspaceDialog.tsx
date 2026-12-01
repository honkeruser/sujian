import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "../../components/Button";
import { ErrorBanner } from "../../components/ErrorBanner";
import { Modal } from "../../components/Modal";
import type { AppError } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";

type DialogMode = "create" | "init";

interface NewWorkspaceDialogProps {
  open: boolean;
  mode: DialogMode;
  path: string;
  defaultName: string;
  busy: boolean;
  error: AppError | null;
  onClose: () => void;
  onConfirm: (name: string) => void;
}

const FORM_ID = "sujian-new-workspace-form";

export function NewWorkspaceDialog({
  open,
  mode,
  path,
  defaultName,
  busy,
  error,
  onClose,
  onConfirm,
}: NewWorkspaceDialogProps) {
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (open) {
      setName(defaultName);
    }
  }, [open, defaultName]);

  const canSubmit = name.trim().length > 0 && !busy;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onConfirm(name.trim());
  }

  const title =
    mode === "init"
      ? t("newWorkspace.initTitle")
      : t("newWorkspace.title");
  const description =
    mode === "init"
      ? t("newWorkspace.initDesc")
      : t("newWorkspace.desc");

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) {
          onClose();
        }
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("newWorkspace.cancel")}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            disabled={!canSubmit}
            leadingIcon={
              busy ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : undefined
            }
          >
            {busy
              ? t("newWorkspace.creating")
              : mode === "init"
                ? t("newWorkspace.initConfirm")
                : t("newWorkspace.confirm")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <ErrorBanner error={error} />
        ) : null}

        <div>
          <label
            htmlFor="workspace-name"
            className="text-xs font-medium text-ink"
          >
            {t("newWorkspace.nameLabel")}
          </label>
          <input
            id="workspace-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            disabled={busy}
            autoFocus
            placeholder={t("newWorkspace.namePlaceholder")}
            className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-muted/60 focus:border-seal focus:outline-none focus:ring-2 focus:ring-seal/20 disabled:opacity-60"
          />
        </div>

        <div>
          <p className="text-xs font-medium text-ink">
            {t("newWorkspace.pathLabel")}
          </p>
          <p className="mt-1.5 break-all rounded-lg bg-paper px-3 py-2 font-mono text-[11px] leading-5 text-muted">
            {path}
          </p>
        </div>
      </form>
    </Modal>
  );
}

