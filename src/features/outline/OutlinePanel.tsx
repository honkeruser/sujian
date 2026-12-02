import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import {
  buildOutlineTree,
  collectParentIds,
  flattenOutline,
  type OutlineHeading,
} from "./outline-model";

interface OutlinePanelProps {
  headings: OutlineHeading[];
  activePos: number | null;
  onJump: (pos: number) => void;
}

export function OutlinePanel({
  headings,
  activePos,
  onJump,
}: OutlinePanelProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const activeRef = useRef<HTMLButtonElement>(null);

  const tree = useMemo(() => buildOutlineTree(headings), [headings]);
  const allIds = useMemo(() => {
    const ids = new Set<string>();
    for (const heading of headings) {
      ids.add("h-" + heading.pos);
    }
    return ids;
  }, [headings]);

  useEffect(() => {
    setCollapsed((current) => {
      const next = new Set<string>();
      let changed = false;
      for (const id of current) {
        if (allIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [allIds]);

  const flat = useMemo(() => flattenOutline(tree, collapsed), [collapsed, tree]);
  const parentIds = useMemo(() => collectParentIds(tree), [tree]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [activePos, flat.length]);

  if (tree.length === 0) {
    return <p className="text-xs text-tertiary">{t("inspector.emptyOutline")}</p>;
  }

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleAll() {
    if (collapsed.size > 0) {
      setCollapsed(new Set());
      return;
    }
    setCollapsed(new Set(parentIds));
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] text-tertiary">
          {tree.length} {t("outline.count")}
        </p>
        {parentIds.length > 0 ? (
          <button
            type="button"
            onClick={toggleAll}
            className="rounded px-1.5 py-0.5 text-[11px] text-tertiary hover:bg-subtle hover:text-primary"
          >
            {collapsed.size > 0 ? t("outline.expandAll") : t("outline.collapseAll")}
          </button>
        ) : null}
      </div>
      <div role="tree" aria-label={t("outline.title")} className="space-y-0.5">
        {flat.map((node) => {
          const expanded = !collapsed.has(node.id);
          const active = node.pos === activePos;
          return (
            <div
              key={node.id}
              role="treeitem"
              aria-level={node.depth + 1}
              aria-expanded={node.hasChildren ? expanded : undefined}
              aria-selected={active}
            >
              <div
                className={cn(
                  "flex items-start gap-0.5 rounded-md pr-1",
                  active ? "bg-selected text-accent" : "text-secondary",
                )}
                style={{ paddingLeft: node.depth * 12 }}
              >
                {node.hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggle(node.id)}
                    aria-label={
                      expanded
                        ? t("outline.collapseHeading")
                        : t("outline.expandHeading")
                    }
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-tertiary hover:bg-subtle hover:text-primary"
                  >
                    {expanded ? (
                      <ChevronDown size={16} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={16} aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <span className="w-5 shrink-0" aria-hidden="true" />
                )}
                <button
                  ref={active ? activeRef : undefined}
                  type="button"
                  onClick={() => onJump(node.pos)}
                  title={node.text}
                  className={cn(
                    "min-w-0 flex-1 rounded px-1 py-1 text-left text-xs leading-snug",
                    active
                      ? "text-accent"
                      : "hover:bg-subtle hover:text-primary",
                  )}
                >
                  <span className="line-clamp-2">{node.text}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

