import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface SearchHighlightRange {
  from: number;
  to: number;
}

export const searchHighlightKey = new PluginKey<DecorationSet>(
  "sujianSearchHighlight",
);

/** Temporary inline decoration used to reveal a search hit for two seconds. */
export const SearchHighlight = Extension.create({
  name: "sujianSearchHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: searchHighlightKey,
        state: {
          init: () => DecorationSet.empty,
          apply(transaction, current) {
            const range = transaction.getMeta(searchHighlightKey) as
              | SearchHighlightRange
              | null
              | undefined;
            if (range === null) {
              return DecorationSet.empty;
            }
            if (range) {
              return DecorationSet.create(transaction.doc, [
                Decoration.inline(range.from, range.to, {
                  class: "sujian-search-hit",
                }),
              ]);
            }
            return current.map(transaction.mapping, transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return searchHighlightKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

function rangeInNode(
  doc: ProseMirrorNode,
  needle: string,
): SearchHighlightRange | null {
  let found: SearchHighlightRange | null = null;
  doc.descendants((node, pos) => {
    if (found !== null) {
      return false;
    }
    if (!node.isText || !node.text) {
      return true;
    }
    const index = node.text.toLowerCase().indexOf(needle.toLowerCase());
    if (index >= 0) {
      found = { from: pos + index, to: pos + index + needle.length };
      return false;
    }
    return true;
  });
  return found;
}

/** Finds the first occurrence of the query (or one of its terms) in a doc. */
export function findSearchRange(
  doc: ProseMirrorNode,
  query: string,
): SearchHighlightRange | null {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return (
    rangeInNode(doc, trimmed) ??
    trimmed
      .split(/\s+/)
      .filter((term) => term.length > 0)
      .map((term) => rangeInNode(doc, term))
      .find((range) => range !== null) ??
    null
  );
}

export function applySearchHighlight(
  editor: Editor,
  range: SearchHighlightRange,
): void {
  editor.view.dispatch(
    editor.state.tr.setMeta(searchHighlightKey, range),
  );
}

export function clearSearchHighlight(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setMeta(searchHighlightKey, null),
  );
}

