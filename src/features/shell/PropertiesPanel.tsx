import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";

import { basename, formatTimestamp } from "../../lib/format";
import { onPageSaved } from "../../lib/page-events";
import * as storage from "../../lib/storage";
import type { PageMeta, PageNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError } from "../../stores/toast-store";
import { countText } from "../editor/counts";

interface PropertiesPanelProps {
  page: PageNode;
  notebookName: string | null;
  sectionName: string | null;
  onChanged: () => void | Promise<void>;
}

function PropertyRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-xs text-tertiary">{label}</dt>
      <dd className="min-w-0 break-words text-right text-xs text-secondary">
        {children}
      </dd>
    </div>
  );
}

export function PropertiesPanel({
  page,
  notebookName,
  sectionName,
  onChanged,
}: PropertiesPanelProps) {
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [savingTags, setSavingTags] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const content = await storage.pageRead(page.relPath);
      setMeta(content.meta);
      setBody(content.body);
    } catch (error) {
      setMeta(null);
      notifyError(t("page.loading"), error);
    } finally {
      setLoading(false);
    }
  }, [page.relPath]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      onPageSaved((relPath) => {
        if (relPath === page.relPath) {
          void load();
        }
      }),
    [load, page.relPath],
  );

  const counts = useMemo(() => countText(body), [body]);
  const tags = meta?.tags ?? [];
  const pathLabel =
    [notebookName, sectionName].filter((part): part is string => !!part).join(" / ") ||
    page.relPath;

  async function saveTags(next: string[]): Promise<void> {
    if (savingTags) {
      return;
    }
    setSavingTags(true);
    try {
      const updated = await storage.pageTagsUpdate(page.relPath, next);
      setMeta(updated);
      await onChanged();
    } catch (error) {
      notifyError(t("inspector.tagSaveFailed"), error);
    } finally {
      setSavingTags(false);
    }
  }

  function addTag(): void {
    const value = tagDraft.trim();
    if (!value || tags.includes(value)) {
      setTagDraft("");
      return;
    }
    setTagDraft("");
    void saveTags([...tags, value]);
  }

  if (loading && !meta) {
    return <p className="text-xs text-tertiary">{t("page.loading")}</p>;
  }

  return (
    <div>
      <dl className="space-y-3">
        <PropertyRow label={t("inspector.title")}>{meta?.title ?? page.title}</PropertyRow>
        <PropertyRow label={t("inspector.path")}>{pathLabel}</PropertyRow>
        <PropertyRow label={t("inspector.created")}>
          {formatTimestamp(meta?.created ?? page.created)}
        </PropertyRow>
        <PropertyRow label={t("inspector.updated")}>
          {formatTimestamp(meta?.updated ?? page.updated)}
        </PropertyRow>
        <PropertyRow label={t("inspector.words")}>{counts.words}</PropertyRow>
        <PropertyRow label={t("inspector.characters")}>{counts.chars}</PropertyRow>
        <PropertyRow label={t("inspector.filename")}>
          {basename(page.relPath)}
        </PropertyRow>
      </dl>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-[11px] text-tertiary">{t("inspector.tags")}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.length > 0 ? (
            tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-app px-2 py-0.5 text-[11px] text-secondary"
              >
                {tag}
                <button
                  type="button"
                  disabled={savingTags}
                  onClick={() =>
                    void saveTags(tags.filter((value) => value !== tag))
                  }
                  aria-label={`${t("inspector.removeTag")} ${tag}`}
                  className="rounded-full text-tertiary hover:text-danger disabled:opacity-40"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </span>
            ))
          ) : (
            <span className="text-xs text-tertiary">{t("inspector.noTags")}</span>
          )}
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <input
            value={tagDraft}
            disabled={savingTags}
            onChange={(event) => setTagDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag();
              }
            }}
            placeholder={t("inspector.addTagPlaceholder")}
            aria-label={t("inspector.addTag")}
            maxLength={32}
            className="min-w-0 flex-1 rounded-md border border-line bg-app px-2 py-1 text-xs text-primary placeholder:text-tertiary focus:border-seal focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={addTag}
            disabled={savingTags || tagDraft.trim().length === 0}
            aria-label={t("inspector.addTag")}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

