import { Node, mergeAttributes } from "@tiptap/core";

/**
 * A block-level callout that persists as a GitHub/Obsidian flavoured
 * blockquote, e.g. `> [!TIP]` followed by the quoted content.
 */
export const SujianHighlightBlock = Node.create({
  name: "highlightBlock",
  group: "block",
  content: "block+",
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-type="highlightBlock"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "highlightBlock",
        class: "sujian-callout",
      }),
      0,
    ];
  },
});
