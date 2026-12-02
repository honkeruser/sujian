import { mergeAttributes } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";

export const SujianHighlight = Highlight.extend({
  renderHTML({ HTMLAttributes }) {
    const color =
      typeof HTMLAttributes.color === "string"
        ? HTMLAttributes.color
        : "yellow";
    return [
      "mark",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-color": color,
        class: "sujian-highlight",
      }),
      0,
    ];
  },
});
