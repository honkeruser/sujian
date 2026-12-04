import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        app: "var(--bg)",
        paper: "var(--bg)",
        chrome: "var(--chrome-bg)",
        rail: "var(--rail-bg)",
        surface: {
          DEFAULT: "var(--surface)",
          2: "var(--surface-2)",
          3: "var(--surface-3)",
        },
        ink: "var(--text-1)",
        muted: "var(--text-2)",
        line: "var(--border)",
        primary: "var(--text-1)",
        secondary: "var(--text-2)",
        tertiary: "var(--text-3)",
        accent: "var(--accent)",
        "accent-strong": "var(--accent-strong)",
        "on-accent": "var(--on-accent)",
        danger: "var(--danger)",
        "on-danger": "var(--on-danger)",
        success: "var(--success)",
        warning: "var(--warning)",
        "border-strong": "var(--border-strong)",
        subtle: "var(--hover)",
        selected: "var(--selected)",
        seal: {
          DEFAULT: "var(--accent)",
          dark: "var(--accent-strong)",
        },
        moss: "var(--success)",
      },
      fontFamily: {
        sans: ["var(--font-ui)"],
        serif: ["var(--font-serif)"],
        reading: ["var(--font-reading)"],
        mono: ["var(--font-mono)"],
      },
      boxShadow: {
        card: "var(--shadow-card)",
      },
      borderRadius: {
        DEFAULT: "var(--radius-sm)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-xl)",
      },
    },
  },
  plugins: [],
};

export default config;

