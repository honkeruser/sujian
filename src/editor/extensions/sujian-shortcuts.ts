import { Extension } from "@tiptap/core";

export const SujianShortcuts = Extension.create({
  name: "sujianShortcuts",

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
      "Mod-Shift-7": () => this.editor.commands.toggleOrderedList(),
      "Mod-Shift-8": () => this.editor.commands.toggleBulletList(),
      "Mod-Shift-9": () => this.editor.commands.toggleTaskList(),
      "Mod-Shift-q": () => this.editor.commands.toggleBlockquote(),
      "Mod-Shift-c": () => this.editor.commands.toggleCodeBlock(),
      "Mod-Alt-1": () => this.editor.commands.toggleHeading({ level: 1 }),
      "Mod-Alt-2": () => this.editor.commands.toggleHeading({ level: 2 }),
      "Mod-Alt-3": () => this.editor.commands.toggleHeading({ level: 3 }),
      "Mod-Alt-4": () => this.editor.commands.toggleHeading({ level: 4 }),
      "Mod-Shift-h": () =>
        this.editor.commands.toggleHighlight({ color: "yellow" }),
    };
  },
});
