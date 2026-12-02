import {
  Clock,
  Feather,
  FileText,
  FolderOpen,
  FolderPlus,
  HardDrive,
  X,
} from "lucide-react";
import { BrandMark } from "../../components/BrandMark";
import { Button } from "../../components/Button";
import { EmptyStateIllustration } from "../../components/EmptyStateIllustration";
import { ErrorBanner } from "../../components/ErrorBanner";
import { cn, formatDateTime } from "../../lib/format";
import type { AppError, RecentWorkspace } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";

interface WelcomeScreenProps {
  recent: RecentWorkspace[];
  busy: boolean;
  error: AppError | null;
  onNewWorkspace: () => void;
  onOpenFolder: () => void;
  onOpenRecent: (path: string) => void;
  onRemoveRecent: (path: string) => void;
  onDismissError: () => void;
}

interface FeatureProps {
  icon: typeof HardDrive;
  title: string;
  description: string;
}

function Feature({ icon: Icon, title, description }: FeatureProps) {
  return (
    <li className="flex gap-3.5">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-moss">
        <Icon size={16} aria-hidden="true" />
      </span>
      <span>
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-xs leading-6 text-muted">
          {description}
        </span>
      </span>
    </li>
  );
}

export function WelcomeScreen({
  recent,
  busy,
  error,
  onNewWorkspace,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
  onDismissError,
}: WelcomeScreenProps) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark size="sm" />
            <div>
              <p className="font-serif text-lg leading-none">{t("app.name")}</p>
              <p className="mt-1 text-[11px] tracking-wide text-muted">
                {t("app.tagline")}
              </p>
            </div>
          </div>
          <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11px] text-muted">
            {t("welcome.versionBadge")}
          </span>
        </header>

        <main className="my-auto grid items-center gap-14 py-12 lg:grid-cols-[1.15fr_0.85fr]">
          <section aria-labelledby="welcome-heading">
            <div className="mb-7 flex items-center gap-4">
              <EmptyStateIllustration variant="workspace" size={112} />
              <p className="max-w-[13rem] text-xs leading-6 text-tertiary">
                {t("welcome.emptyGuide")}
              </p>
            </div>
            <p className="text-xs font-medium tracking-[0.2em] text-seal">
              {t("welcome.eyebrow")}
            </p>
            <h1
              id="welcome-heading"
              className="mt-4 font-serif text-4xl leading-tight text-ink sm:text-5xl"
            >
              {t("welcome.titleLine1")}
              <br />
              {t("welcome.titleLine2")}
            </h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-muted">
              {t("app.description")}
            </p>
            <ul className="mt-9 grid max-w-md gap-5">
              <Feature
                icon={HardDrive}
                title={t("welcome.featureLocal")}
                description={t("welcome.featureLocalDesc")}
              />
              <Feature
                icon={FileText}
                title={t("welcome.featurePlain")}
                description={t("welcome.featurePlainDesc")}
              />
              <Feature
                icon={Feather}
                title={t("welcome.featureQuiet")}
                description={t("welcome.featureQuietDesc")}
              />
            </ul>
          </section>

          <aside className="rounded-2xl border border-line bg-surface p-6 shadow-card">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-ink">
                {t("welcome.startTitle")}
              </h2>
              <span className="text-[11px] text-muted">v0.1</span>
            </div>

            {error ? (
              <div className="mt-4">
                <ErrorBanner error={error} onDismiss={onDismissError} />
              </div>
            ) : null}

            <div className="mt-5 grid gap-2">
              <Button
                variant="primary"
                leadingIcon={<FolderPlus size={16} aria-hidden="true" />}
                onClick={onNewWorkspace}
                disabled={busy}
              >
                {t("welcome.newWorkspace")}
              </Button>
              <Button
                leadingIcon={<FolderOpen size={16} aria-hidden="true" />}
                onClick={onOpenFolder}
                disabled={busy}
              >
                {t("welcome.openFolder")}
              </Button>
            </div>

            <div className="my-6 h-px bg-line" />

            <section aria-labelledby="recent-heading">
              <div className="flex items-baseline justify-between">
                <h3
                  id="recent-heading"
                  className="text-xs font-medium text-muted"
                >
                  {t("welcome.recentTitle")}
                </h3>
                <span className="text-[11px] text-muted">
                  {recent.length}
                  {t("welcome.recentLimit")}
                </span>
              </div>

              {recent.length === 0 ? (
                <p className="mt-3 text-xs leading-6 text-muted">
                  {t("welcome.recentEmpty")}
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {recent.map((item) => (
                    <li key={item.path}>
                      <div
                        className={cn(
                          "group flex items-center gap-1 rounded-lg pr-1 transition-colors",
                          item.exists ? "hover:bg-paper" : "opacity-70",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenRecent(item.path)}
                          disabled={!item.exists || busy}
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40 disabled:cursor-not-allowed"
                        >
                          <Clock
                            size={16}
                            className="shrink-0 text-muted"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-ink">
                              {item.name}
                            </span>
                            <span className="block truncate text-[11px] text-muted">
                              {item.path}
                            </span>
                          </span>
                          {item.exists ? (
                            <span className="shrink-0 text-[10px] text-muted/70">
                              {formatDateTime(item.lastOpened)}
                            </span>
                          ) : (
                            <span className="shrink-0 rounded bg-line/60 px-1.5 py-0.5 text-[10px] text-muted">
                              {t("welcome.missing")}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveRecent(item.path)}
                          disabled={busy}
                          aria-label={t("welcome.removeRecent")}
                          title={t("welcome.removeRecent")}
                          className="rounded-md p-1.5 text-muted opacity-0 transition hover:bg-line/60 hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40 group-hover:opacity-100"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </main>

        <footer className="flex items-center justify-between text-[11px] text-muted">
          <span>{t("welcome.footerPrivacy")}</span>
          <span>{t("welcome.footerBrand")}</span>
        </footer>
      </div>
    </div>
  );
}

