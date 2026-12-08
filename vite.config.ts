import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const PDFJS_DIR = path.resolve("node_modules/pdfjs-dist");
const PDFJS_GROUPS = ["cmaps", "standard_fonts"] as const;

/**
 * pdf.js loads CMaps and standard fonts lazily at runtime. Copy the small
 * offline asset sets into the build and serve them from node_modules during
 * development, so a PDF never needs a network request.
 */
function pdfjsAssets(): Plugin {
  return {
    name: "sujian-pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = (request.url ?? "").split("?")[0] ?? "";
        const match = /^\/pdfjs\/(cmaps|standard_fonts)\/([^/]+)$/.exec(pathname);
        if (!match) {
          next();
          return;
        }
        const group = match[1] as (typeof PDFJS_GROUPS)[number];
        const name = decodeURIComponent(match[2] ?? "");
        const root = path.join(PDFJS_DIR, group);
        const file = path.join(root, name);
        if (path.dirname(file) !== root || !fs.existsSync(file)) {
          next();
          return;
        }
        response.setHeader(
          "Content-Type",
          group === "cmaps" ? "application/octet-stream" : "font/opentype",
        );
        fs.createReadStream(file).pipe(response);
      });
    },
    generateBundle() {
      for (const group of PDFJS_GROUPS) {
        for (const name of fs.readdirSync(path.join(PDFJS_DIR, group))) {
          this.emitFile({
            type: "asset",
            fileName: "pdfjs/" + group + "/" + name,
            source: fs.readFileSync(path.join(PDFJS_DIR, group, name)),
          });
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), pdfjsAssets()],
  clearScreen: false,
  define: {
    "process.env.IS_PREACT": JSON.stringify("false"),
    "process.env.NODE_ENV": JSON.stringify(
      mode === "development" ? "development" : "production",
    ),
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/.ohmyagent/**"],
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
}));

