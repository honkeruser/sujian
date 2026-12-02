import { Node, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { t } from "../../locales/zh-CN";
import * as storage from "../../lib/storage";
import {
  copyDrawAsImage,
  copyDrawAsMarkdown,
  copyDrawBlock,
  deleteDrawBlock,
  exportDrawPng,
  exportDrawSvg,
  selectDrawBlock,
} from "./draw-actions";
import { formatDrawMeta, normalizeDrawTitle } from "./draw-model";

export interface DrawOpenRequest {
  editor: Editor;
  file: string;
  title: string;
  pos: number;
  isNew?: boolean;
}

interface DrawBlockOptions {
  onOpen: (request: DrawOpenRequest) => void;
}

function attrString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function attrNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function svgDataUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function isSvgSource(value: string | null): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trimStart();
  return trimmed.startsWith("<svg") || trimmed.startsWith("<?xml");
}

export const DrawBlock = Node.create<DrawBlockOptions>({
  name: "drawBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  isolating: true,

  addOptions() {
    return { onOpen: () => undefined };
  },

  addAttributes() {
    return {
      file: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-file") ?? "",
        renderHTML: (attributes) => ({
          "data-file": attrString(attributes.file),
        }),
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-title") ?? "",
        renderHTML: (attributes) => ({
          "data-title": attrString(attributes.title),
        }),
      },
      extra: { default: {}, rendered: false },
      thumbnailSvg: { default: null, rendered: false },
      mtimeMs: { default: 0, rendered: false },
      elementCount: { default: 0, rendered: false },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-draw-block]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      {
        ...HTMLAttributes,
        "data-draw-block": "true",
        class: "sujian-draw-card",
      },
      t("editor.draw.placeholder"),
    ];
  },

  addNodeView() {
    const onOpen = this.options.onOpen;
    return ({ node, editor, getPos }) => {
      let fileRef = attrString(node.attrs.file);
      let titleRef = attrString(node.attrs.title);
      let countRef = attrNumber(node.attrs.elementCount);
      let mtimeRef = attrNumber(node.attrs.mtimeMs);
      let stateKind: "empty" | "loading" | "ready" | "missing" | "error" =
        "empty";
      let destroyed = false;
      let confirmDelete = false;
      let confirmTimer: number | null = null;

      const card = document.createElement("div");
      card.className = "sujian-draw-card";
      card.contentEditable = "false";
      card.dataset.state = "empty";
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", t("editor.draw.cardLabel"));

      const thumb = document.createElement("div");
      thumb.className = "sujian-draw-thumb";
      const thumbPlaceholder = document.createElement("span");
      thumbPlaceholder.className = "sujian-draw-thumb-placeholder";
      thumbPlaceholder.textContent = t("editor.draw.thumbPlaceholder");
      const thumbImg = document.createElement("img");
      thumbImg.alt = "";
      thumbImg.draggable = false;
      thumbImg.hidden = true;
      thumb.append(thumbPlaceholder, thumbImg);

      const body = document.createElement("div");
      body.className = "sujian-draw-body";
      const title = document.createElement("p");
      title.className = "sujian-draw-title";
      const meta = document.createElement("p");
      meta.className = "sujian-draw-meta";
      const statusRow = document.createElement("div");
      statusRow.className = "sujian-draw-status-row";
      statusRow.hidden = true;
      const status = document.createElement("span");
      status.className = "sujian-draw-status";
      const statusButton = document.createElement("button");
      statusButton.type = "button";
      statusButton.className = "sujian-draw-status-action";
      statusButton.hidden = true;
      statusRow.append(status, statusButton);
      body.append(title, meta, statusRow);

      const actions = document.createElement("div");
      actions.className = "sujian-draw-actions";
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.textContent = t("editor.draw.open");
      const moreButton = document.createElement("button");
      moreButton.type = "button";
      moreButton.textContent = t("editor.draw.more");
      moreButton.setAttribute("aria-haspopup", "menu");
      moreButton.setAttribute("aria-expanded", "false");
      actions.append(editButton, moreButton);

      const menu = document.createElement("div");
      menu.className = "sujian-draw-menu";
      menu.setAttribute("role", "menu");
      menu.hidden = true;

      const cardRoot = document.createElement("div");
      cardRoot.className = "sujian-draw-card-inner";
      cardRoot.append(thumb, body);
      card.append(cardRoot, actions, menu);

      function currentPos(): number | null {
        const pos = getPos();
        return typeof pos === "number" ? pos : null;
      }

      function hideMenu(): void {
        menu.hidden = true;
        moreButton.setAttribute("aria-expanded", "false");
      }

      function showMenu(): void {
        resetDeleteConfirm();
        menu.hidden = false;
        moreButton.setAttribute("aria-expanded", "true");
      }

      function openEditor(): void {
        hideMenu();
        const pos = currentPos();
        if (pos === null) {
          return;
        }
        selectDrawBlock(editor, pos);
        const current = editor.state.doc.nodeAt(pos);
        if (!current) {
          return;
        }
        onOpen({
          editor,
          file: attrString(current.attrs.file),
          title: attrString(current.attrs.title),
          pos,
        });
      }

      function setState(
        next: typeof stateKind,
        message: string,
        actionLabel?: string,
        action?: () => void,
      ): void {
        stateKind = next;
        card.dataset.state = next;
        status.textContent = message;
        statusRow.hidden = message.length === 0;
        statusButton.hidden = !actionLabel;
        statusButton.textContent = actionLabel ?? "";
        statusButton.onclick = action ? () => action() : null;
      }

      function renderThumbnail(svg: string | null): void {
        if (isSvgSource(svg)) {
          thumbImg.src = svgDataUrl(svg);
          thumbImg.hidden = false;
          thumbPlaceholder.hidden = true;
          return;
        }
        thumbImg.hidden = true;
        thumbImg.removeAttribute("src");
        thumbPlaceholder.hidden = false;
      }

      function renderMeta(): void {
        if (stateKind === "empty") {
          meta.textContent = t("editor.draw.notCreated");
          return;
        }
        if (stateKind === "loading") {
          meta.textContent = t("editor.draw.loadingMeta");
          return;
        }
        if (stateKind === "missing" || stateKind === "error") {
          meta.textContent = fileRef;
          return;
        }
        meta.textContent = formatDrawMeta(countRef, mtimeRef);
      }

      function refresh(): void {
        if (!fileRef) {
          setState("empty", "");
          renderMeta();
          return;
        }
        const requested = fileRef;
        setState("loading", t("editor.draw.loading"));
        renderMeta();
        void storage
          .drawLoad(requested)
          .then((info) => {
            if (destroyed || requested !== fileRef) {
              return;
            }
            countRef = info.elementCount;
            mtimeRef = info.mtimeMs;
            if (!titleRef && info.title) {
              titleRef = info.title;
              title.textContent = normalizeDrawTitle(info.title);
            }
            renderThumbnail(info.thumbnailSvg);
            setState("ready", "");
            renderMeta();
          })
          .catch((error: unknown) => {
            if (destroyed || requested !== fileRef) {
              return;
            }
            const missing =
              storage.isStorageError(error) && error.code === "ASSET_NOT_FOUND";
            renderThumbnail(null);
            if (missing) {
              setState(
                "missing",
                t("editor.draw.missing"),
                t("editor.draw.recreate"),
                openEditor,
              );
            } else {
              setState(
                "error",
                t("editor.draw.loadFailed"),
                t("editor.draw.retry"),
                refresh,
              );
            }
            renderMeta();
          });
      }

      function resetDeleteConfirm(): void {
        confirmDelete = false;
        if (confirmTimer !== null) {
          window.clearTimeout(confirmTimer);
          confirmTimer = null;
        }
        const label = menu.querySelector('[data-action="delete"]');
        if (label instanceof HTMLElement) {
          label.textContent = t("editor.draw.delete");
        }
      }

      function menuItem(
        label: string,
        action: () => void,
        actionName?: string,
      ): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.textContent = label;
        if (actionName) {
          button.dataset.action = actionName;
        }
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          hideMenu();
          action();
        });
        return button;
      }

      const openItem = menuItem(t("editor.draw.open"), openEditor);
      const refreshItem = menuItem(t("editor.draw.refresh"), refresh);
      const copyItem = menuItem(t("editor.draw.copyMarkdown"), () => {
        const pos = currentPos();
        if (pos !== null) {
          void copyDrawBlock(editor, pos);
        }
      });
      const copyTextItem = menuItem(t("editor.draw.copyAsText"), () => {
        void copyDrawAsMarkdown(fileRef);
      });
      const exportPngItem = menuItem(t("editor.draw.exportPng"), () => {
        void exportDrawPng(fileRef, titleRef);
      });
      const exportSvgItem = menuItem(t("editor.draw.exportSvg"), () => {
        void exportDrawSvg(fileRef, titleRef);
      });
      const copyImageItem = menuItem(t("editor.draw.copyImage"), () => {
        void copyDrawAsImage(fileRef);
      });
      const deleteItem = menuItem(
        t("editor.draw.delete"),
        () => {
          if (!confirmDelete) {
            confirmDelete = true;
            deleteItem.textContent = t("editor.draw.deleteConfirm");
            confirmTimer = window.setTimeout(resetDeleteConfirm, 3200);
            return;
          }
          resetDeleteConfirm();
          const pos = currentPos();
          if (pos !== null) {
            deleteDrawBlock(editor, pos);
          }
        },
        "delete",
      );
      menu.append(
        openItem,
        refreshItem,
        copyItem,
        copyTextItem,
        exportPngItem,
        exportSvgItem,
        copyImageItem,
        deleteItem,
      );

      function apply(current: PMNode): void {
        const nextFile = attrString(current.attrs.file);
        const nextTitle = attrString(current.attrs.title);
        const changed = nextFile !== fileRef;
        fileRef = nextFile;
        titleRef = nextTitle;
        countRef = attrNumber(current.attrs.elementCount);
        mtimeRef = attrNumber(current.attrs.mtimeMs);
        title.textContent = titleRef
          ? normalizeDrawTitle(titleRef)
          : t("editor.draw.untitled");
        const thumbSvg = current.attrs.thumbnailSvg;
        renderThumbnail(typeof thumbSvg === "string" ? thumbSvg : null);
        if (!nextFile) {
          setState("empty", "");
          renderMeta();
          return;
        }
        if (changed) {
          refresh();
          return;
        }
        if (
          stateKind !== "ready" &&
          (typeof thumbSvg === "string" || countRef > 0)
        ) {
          setState("ready", "");
        }
        renderMeta();
      }

      apply(node);
      if (fileRef) {
        refresh();
      }

      card.addEventListener("mousedown", (event) => {
        if (event.button !== 0) {
          return;
        }
        const target = event.target;
        if (target instanceof Element && target.closest("button")) {
          return;
        }
        event.preventDefault();
        const pos = currentPos();
        if (pos !== null) {
          selectDrawBlock(editor, pos);
        }
      });

      card.addEventListener("dblclick", (event) => {
        const target = event.target;
        if (target instanceof Element && target.closest("button")) {
          return;
        }
        event.preventDefault();
        openEditor();
      });

      editButton.addEventListener("mousedown", (event) => event.stopPropagation());
      moreButton.addEventListener("mousedown", (event) => event.stopPropagation());
      editButton.addEventListener("click", (event) => {
        event.stopPropagation();
        openEditor();
      });
      moreButton.addEventListener("click", (event) => {
        event.stopPropagation();
        if (menu.hidden) {
          showMenu();
        } else {
          hideMenu();
        }
      });

      const onPointerDown = (event: PointerEvent): void => {
        const target = event.target;
        if (target instanceof HTMLElement && card.contains(target)) {
          return;
        }
        hideMenu();
      };
      document.addEventListener("pointerdown", onPointerDown, true);

      thumbImg.addEventListener("error", () => {
        thumbImg.hidden = true;
        thumbPlaceholder.hidden = false;
      });

      return {
        dom: card,
        stopEvent: () => true,
        ignoreMutation: () => true,
        update: (updated: PMNode) => {
          if (updated.type !== node.type) {
            return false;
          }
          apply(updated);
          return true;
        },
        destroy: () => {
          destroyed = true;
          resetDeleteConfirm();
          document.removeEventListener("pointerdown", onPointerDown, true);
        },
      };
    };
  },
});
