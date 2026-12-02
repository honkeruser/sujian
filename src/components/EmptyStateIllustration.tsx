import { cn } from "../lib/format";

type EmptyStateVariant = "workspace" | "notebook" | "section";

interface EmptyStateIllustrationProps {
  variant: EmptyStateVariant;
  size?: number;
  className?: string;
}

/**
 * Three quiet line drawings for the three empty states. They follow the
 * current text and accent colors instead of shipping their own palette.
 */
export function EmptyStateIllustration({
  variant,
  size = 96,
  className,
}: EmptyStateIllustrationProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn("sujian-empty-art", className)}
      width={size}
      height={size * 0.75}
      viewBox="0 0 96 72"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {variant === "workspace" ? (
        <>
          <rect
            x="18"
            y="10"
            width="44"
            height="52"
            rx="3"
            fill="var(--surface-2)"
          />
          <path d="M62 10v10h10" opacity="0.55" />
          <path d="M28 24h24M28 33h24M28 42h15" opacity="0.5" />
          <circle className="sujian-empty-accent" cx="75" cy="18" r="5" />
          <path d="M58 56l18-18 6 6-18 18-8 2 2-8z" />
          <path d="M74 40l6 6" opacity="0.55" />
        </>
      ) : null}

      {variant === "notebook" ? (
        <>
          <path
            d="M12 18c16-6 28-2 36 4 8-6 20-10 36-4v38c-16-6-28-2-36 4-8-6-20-10-36-4V18z"
            fill="var(--surface-2)"
          />
          <path d="M48 22v38" opacity="0.55" />
          <path d="M21 27c8-2 14-1 20 2M21 35c8-2 14-1 20 2M55 29c6-3 12-4 20-2M55 37c6-3 12-4 20-2" opacity="0.45" />
          <path className="sujian-empty-accent" d="M48 12v6" />
        </>
      ) : null}

      {variant === "section" ? (
        <>
          <path
            d="M17 15h22l7 8h33v39H17V15z"
            fill="var(--surface-2)"
          />
          <path d="M26 32h34M26 40h26M26 48h20" opacity="0.5" />
          <path className="sujian-empty-accent" d="M69 14v14l5-3 5 3V14" />
          <path d="M62 60h14" opacity="0.35" />
        </>
      ) : null}
    </svg>
  );
}

