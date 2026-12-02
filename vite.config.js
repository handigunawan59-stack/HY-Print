import { defineConfig } from "vite";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { sourceArchivePlugin } from "./scripts/source-archive.js";

// Serve the matching PDF.js fonts, CMaps and decoders locally, including in production.
export default defineConfig(({ command }) => ({
  server: {
    proxy: {
      "^/api/settings$": {
        target: "https://hy-print.handigunawan59-aa6.workers.dev",
        changeOrigin: true,
      },
    },
  },
  worker: { format: "es" },
  build: {
    target: "esnext",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/@pdf-lib/standard-fonts/"))
            return "pdf-standard-fonts";
          if (id.includes("/node_modules/pdf-lib/")) return "pdf-export-engine";
        },
      },
    },
  },
  plugins: [
    sourceArchivePlugin(),
    {
      name: "local-pdf-runtime",
      async buildStart() {
        if (command !== "build") return;
        for (const directory of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
          const root = new URL(
            `./node_modules/pdfjs-dist/${directory}/`,
            import.meta.url,
          );
          for (const name of await readdir(root)) {
            if (
              !/\.(pfb|ttf|bcmap|wasm|icc|js)$/.test(name) &&
              !name.startsWith("LICENSE")
            )
              continue;
            this.emitFile({
              type: "asset",
              fileName: `pdfjs/${directory}/${name}`,
              source: await readFile(new URL(name, root)),
            });
          }
        }
      },
      configureServer(server) {
        server.middlewares.use("/pdfjs", async (req, res, next) => {
          const match =
            /^\/(standard_fonts|cmaps|wasm|iccs)\/([\w.-]+\.(?:pfb|ttf|bcmap|wasm|icc|js))$/.exec(
              (req.url || "").split("?")[0],
            );
          if (!match) return next();
          try {
            const data = await readFile(
              fileURLToPath(
                new URL(
                  `./node_modules/pdfjs-dist/${match[1]}/${match[2]}`,
                  import.meta.url,
                ),
              ),
            );
            res.setHeader(
              "Content-Type",
              match[2].endsWith(".wasm")
                ? "application/wasm"
                : match[2].endsWith(".js")
                  ? "text/javascript"
                  : "application/octet-stream",
            );
            res.end(data);
          } catch {
            next();
          }
        });
      },
    },
  ],
}));
