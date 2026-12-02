import { GitBranch, Network, SquareDashed } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "../../locales/zh-CN";
import {
  DRAW_TEMPLATE_IDS,
  drawTemplateLabel,
  type DrawTemplateId,
} from "./draw-model";

interface DrawTemplateDialogProps {
  open: boolean;
  mode: "create" | "recreate";
  busy: boolean;
  onSelect: (template: DrawTemplateId) => void;
  onCancel: () => void;
}

const TEMPLATE_ICONS: Record<DrawTemplateId, ReactNode> = {
  blank: <SquareDashed size={18} aria-hidden="true" />,
  flowchart: <GitBranch size={18} aria-hidden="true" />,
  mindmap: <Network size={18} aria-hidden="true" />,
};

function templateDescription(template: DrawTemplateId): string {
  switch (template) {
    case "blank":
      return t("editor.draw.templateDesc.blank");
    case "flowchart":
      return t("editor.draw.templateDesc.flowchart");
    case "mindmap":
      return t("editor.draw.templateDesc.mindmap");
    default:
      return "";
  }
}

export function DrawTemplateDialog({
  open,
  mode,
  busy,
  onSelect,
  onCancel,
}: DrawTemplateDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="sujian-draw-template-backdrop">
      <div
        className="sujian-draw-template-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sujian-draw-template-title"
      >
        <h2 id="sujian-draw-template-title" className="sujian-draw-template-title">
          {mode === "recreate"
            ? t("editor.draw.recreateTitle")
            : t("editor.draw.templateTitle")}
        </h2>
        <p className="sujian-draw-template-desc">
          {mode === "recreate"
            ? t("editor.draw.recreateDesc")
            : t("editor.draw.templateDesc")}
        </p>
        <div className="sujian-draw-template-grid">
          {DRAW_TEMPLATE_IDS.map((template) => (
            <button
              key={template}
              type="button"
              className="sujian-draw-template-card"
              onClick={() => onSelect(template)}
              disabled={busy}
            >
              <span className="sujian-draw-template-icon" aria-hidden="true">
                {TEMPLATE_ICONS[template]}
              </span>
              <span className="sujian-draw-template-name">
                {drawTemplateLabel(template)}
              </span>
              <span className="sujian-draw-template-note">
                {templateDescription(template)}
              </span>
            </button>
          ))}
        </div>
        <div className="sujian-draw-template-actions">
          <button
            type="button"
            className="sujian-draw-template-cancel"
            onClick={onCancel}
            disabled={busy}
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
