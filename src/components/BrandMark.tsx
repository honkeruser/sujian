import { cn } from "../lib/format";
import { t } from "../locales/zh-CN";

type BrandSize = "sm" | "md" | "lg";

const sizeClasses: Record<BrandSize, string> = {
  sm: "h-9 w-9 rounded-lg text-lg",
  md: "h-11 w-11 rounded-xl text-xl",
  lg: "h-14 w-14 rounded-2xl text-2xl",
};

interface BrandMarkProps {
  size?: BrandSize;
  className?: string;
}

export function BrandMark({ size = "md", className }: BrandMarkProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex select-none items-center justify-center bg-ink font-serif text-paper shadow-sm",
        sizeClasses[size],
        className,
      )}
    >
      {t("app.mark")}
    </div>
  );
}

