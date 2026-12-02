import Image from "@tiptap/extension-image";
import type { Node as PMNode } from "@tiptap/pm/model";
import { loadAssetUrl } from "../image-assets";
import { t } from "../../locales/zh-CN";

const EMPTY_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export const SujianImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("width") ?? element.style.width;
          const value = Number.parseInt(raw, 10);
          return Number.isFinite(value) && value > 0 ? value : null;
        },
        renderHTML: (attributes) => {
          const width =
            typeof attributes.width === "number" && attributes.width > 0
              ? attributes.width
              : null;
          return width ? { width } : {};
        },
      },
    };
  },

  addNodeView() {
    return ({ node }) => {
      const image = document.createElement("img");
      image.className = "sujian-image";
      image.draggable = false;
      image.decoding = "async";

      const apply = (current: PMNode): void => {
        const src = typeof current.attrs.src === "string" ? current.attrs.src : "";
        const alt = typeof current.attrs.alt === "string" ? current.attrs.alt : "";
        const title =
          typeof current.attrs.title === "string" ? current.attrs.title : "";
        const width =
          typeof current.attrs.width === "number" && current.attrs.width > 0
            ? current.attrs.width
            : null;
        image.alt = alt;
        image.title = title || alt;
        image.style.width = width ? String(width) + "px" : "";
        image.classList.remove("is-missing");

        if (src.startsWith(".sujian/assets/")) {
          image.src = EMPTY_PIXEL;
          image.dataset.assetSrc = src;
          void loadAssetUrl(src)
            .then((url) => {
              if (image.dataset.assetSrc === src) {
                image.src = url;
              }
            })
            .catch(() => {
              if (image.dataset.assetSrc === src) {
                image.classList.add("is-missing");
                image.title = t("editor.imageMissing");
              }
            });
        } else {
          delete image.dataset.assetSrc;
          image.src = src;
        }
      };

      apply(node);

      return {
        dom: image,
        update: (updated: PMNode) => {
          if (updated.type !== node.type) {
            return false;
          }
          apply(updated);
          return true;
        },
      };
    };
  },
}).configure({ inline: true });
