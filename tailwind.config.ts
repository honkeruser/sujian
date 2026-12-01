import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        app: "var(--bg)",
        paper: "var(--bg)",
        surface: "var(--surface)",
        ink: "var(--text-1)",
        muted: "var(--text-2)",
        line: "var(--border)",
        primary: "var(--text-1)",
        secondary: "var(--text-2)",
        tertiary: "var(--text-3)",
        accent: "var(--accent)",
        subtle: "var(--hover)",
        selected: "var(--selected)",
        seal: {
          DEFAULT: "var(--accent)",
          dark: "var(--accent-strong)",
        },
        moss: "#5f6f52",
      },
      fontFamily: {
        sans: ['"Segoe UI"', '"Microsoft YaHei UI"', '"PingFang SC"', "sans-serif"],
        serif: ['"Noto Serif SC"', '"Songti SC"', "SimSun", "serif"],
      },
      boxShadow: {
        card: "0 24px 70px -40px rgba(36, 33, 28, 0.45)",
      },
    },
  },
  plugins: [],
};

export default config;

