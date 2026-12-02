import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { Node as PMNode } from "@tiptap/pm/model";
import { CODE_LANGUAGES, lowlight } from "../lowlight";
import { t } from "../../locales/zh-CN";

export const SujianCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, editor }) => {
      const wrapper = document.createElement("div");
      wrapper.className = "sujian-codeblock";
      const header = document.createElement("div");
      header.className = "sujian-codeblock-header";
      header.dataset.label = t("editor.codeBlock");
      header.contentEditable = "false";
      const select = document.createElement("select");
      select.className = "sujian-codeblock-language";
      select.contentEditable = "false";
      select.setAttribute("aria-label", t("editor.codeLanguage"));
      header.append(select);
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      pre.append(code);
      wrapper.append(header, pre);

      const fillOptions = (language: string): void => {
        const values = new Set(CODE_LANGUAGES.map((item) => item.value));
        select.replaceChildren();
        const plain = document.createElement("option");
        plain.value = "";
        plain.textContent = t("editor.codePlain");
        select.append(plain);
        for (const item of CODE_LANGUAGES) {
          const option = document.createElement("option");
          option.value = item.value;
          option.textContent = item.label;
          select.append(option);
        }
        if (language && !values.has(language)) {
          const option = document.createElement("option");
          option.value = language;
          option.textContent = language;
          select.append(option);
        }
        select.value = language;
      };

      const languageOf = (current: PMNode): string => {
        const value = current.attrs.language;
        return typeof value === "string" ? value : "";
      };

      fillOptions(languageOf(node));
      select.addEventListener("change", () => {
        editor
          .chain()
          .focus()
          .updateAttributes("codeBlock", {
            language: select.value || null,
          })
          .run();
      });
      select.addEventListener("mousedown", (event) => {
        event.stopPropagation();
      });

      return {
        dom: wrapper,
        contentDOM: code,
        update: (updated: PMNode) => {
          if (updated.type !== node.type) {
            return false;
          }
          const language = languageOf(updated);
          if (select.value !== language) {
            fillOptions(language);
          }
          return true;
        },
        stopEvent: (event: Event) => event.target === select,
      };
    };
  },
}).configure({
  lowlight,
  defaultLanguage: null,
});
