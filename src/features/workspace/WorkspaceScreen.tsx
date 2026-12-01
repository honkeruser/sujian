import { ArrowLeftRight } from "lucide-react";
import { BrandMark } from "../../components/BrandMark";
import { Button } from "../../components/Button";
import { formatDateTime } from "../../lib/format";
import type { WorkspaceInfo } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";

interface WorkspaceScreenProps {
  workspace: WorkspaceInfo;
  onSwitch: () => void;
}

export function WorkspaceScreen({ workspace, onSwitch }: WorkspaceScreenProps) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line/70 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4 sm:px-10">
          <div className="flex items-center gap-3">
            <BrandMark size="sm" />
            <div>
              <p className="font-serif text-base leading-none">{t("app.name")}</p>
              <p className="mt-1 text-[11px] text-muted">{t("app.tagline")}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[11px] text-muted sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-moss" aria-hidden="true" />
              {t("app.localBadge")}
            </span>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<ArrowLeftRight size={14} aria-hidden="true" />}
              onClick={onSwitch}
            >
              {t("workspace.switch")}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-10">
        <section className="rounded-2xl border border-line bg-surface p-8 shadow-card sm:p-10">
          <div className="flex flex-wrap items-start gap-5">
            <BrandMark size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="font-serif text-3xl leading-tight text-ink">
                {workspace.name}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-7 text-muted">
                {t("workspace.readyDesc")}
              </p>
            </div>
            <span className="rounded-full border border-moss/25 bg-moss/10 px-3 py-1 text-[11px] font-medium text-moss">
              {t("workspace.ready")}
            </span>
          </div>

          <dl className="mt-8 grid gap-x-8 gap-y-5 border-t border-line pt-8 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-[11px] text-muted">
                {t("workspace.pathLabel")}
              </dt>
              <dd className="mt-1 break-all font-mono text-xs leading-6 text-ink">
                {workspace.path}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted">
                {t("workspace.idLabel")}
              </dt>
              <dd className="mt-1 font-mono text-xs leading-6 text-ink">
                {workspace.id}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted">
                {t("workspace.createdLabel")}
              </dt>
              <dd className="mt-1 text-xs leading-6 text-ink">
                {formatDateTime(workspace.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted">
                {t("workspace.metaDirLabel")}
              </dt>
              <dd className="mt-1 font-mono text-xs leading-6 text-ink">
                {t("workspace.metaDirValue")}
              </dd>
            </div>
          </dl>
        </section>

        <p className="mt-6 px-1 text-xs text-muted">
          {t("workspace.localNote")}
        </p>
      </main>
    </div>
  );
}

