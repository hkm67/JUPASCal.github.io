import { runtime, cycle, outputDir, publicTemplates, fillYears, shareCard } from "./scripts/utils/runtime_data.mjs";
import { verifiedWorkbook, workbookName, workbookType, workbookPage } from "./scripts/utils/workbook_2027.mjs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const projectDir = fileURLToPath(new URL(".", import.meta.url));
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

// Build stamp — uniquely identifies the exact deploy (for bug reports) WITHOUT a
// manual version bump. See VERSIONING.md: routine pushes aren't versioned, the
// build stamp covers per-deploy identity; only releases bump package.json.
const buildSha = (() => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7); // CI (Actions)
  try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "dev"; }
})();
const buildDate = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (build time)
// Single source of truth for the programme count: the unified dataset's length,
// read at build time and injected as __PROGRAMME_COUNT__. Avoids hardcoding the
// number in the UI (it changes whenever programmes are added/removed).
const unifiedData = JSON.parse(readFileSync(resolve(projectDir, runtime.programmes), "utf-8"));
const programmeCount = Array.isArray(unifiedData) ? unifiedData.length : 0;

const runtimeDataFiles = new Set(Object.values(runtime).map((path) => "/" + path));

function serveDataMiddleware() {
  return async (req: any, res: any, next: any) => {
    // Only serve files fetched at runtime. Other JSON files under /data are
    // imported by TS modules, so Vite must transform them into JS modules.
    const [urlPath, query] = (req.url ?? "").split("?");
    if (urlPath === "/og-image.png") {
      res.setHeader("Content-Type", "image/png");
      res.end(await readFile(resolve(projectDir, shareCard)));
      return;
    }
    // Vite's SPA fallback would otherwise turn /excel/ into the home page.
    if (urlPath === "/excel" || urlPath.startsWith("/excel/")) {
      res.setHeader("Cache-Control", "no-store");
      if (urlPath === "/excel") {
        res.writeHead(302, { Location: "/excel/" }).end();
        return;
      }
      const book = cycle === "2027" && verifiedWorkbook();
      if (urlPath === "/excel/" || urlPath === "/excel/index.html") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(cycle === "2027" ? workbookPage(Boolean(book))
          : await readFile(resolve(projectDir, "public/excel/index.html")));
      } else if (urlPath === "/excel/" + workbookName && book) {
        res.setHeader("Content-Type", workbookType);
        res.end(book);
      } else res.writeHead(404).end();
      return;
    }
    const type = publicTemplates.get(urlPath.slice(1));
    if (type) {
      res.setHeader("Content-Type", type + "; charset=utf-8");
      res.end(fillYears(await readFile(resolve(projectDir, "public", urlPath.slice(1)), "utf8")));
      return;
    }
    if (!runtimeDataFiles.has(urlPath)) return next();
    try {
      const filePath = resolve(projectDir, urlPath.slice(1));
      const content = await readFile(filePath);
      const isJson = urlPath.endsWith(".json");
      res.setHeader("Content-Type", isJson ? "application/json" : "text/plain");
      // Versioned JSON (carries ?v=) is immutable for that
      // version — cache hard so reloads skip the network. The
      // tiny .version sidecar must always revalidate so a data
      // update is noticed. Un-versioned requests get a short
      // cache as a safe default.
      if (isJson && query?.includes("v=")) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (urlPath.endsWith(".version")) {
        res.setHeader("Cache-Control", "no-cache");
      } else {
        res.setHeader("Cache-Control", "public, max-age=300");
      }
      res.end(content);
    } catch {
      next();
    }
  };
}

export default defineConfig({
  build: { outDir: outputDir },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __PROGRAMME_COUNT__: JSON.stringify(programmeCount),
    // Admission cycle (JUPAS entry year) the data targets — see package.json
    // "admissionCycle". Independent of the app version; bump only on a data refresh.
    __ADMISSION_CYCLE__: JSON.stringify(cycle),
    __WORKBOOK_AVAILABLE__: JSON.stringify(cycle === "2027" && Boolean(verifiedWorkbook())),
    __BUILD_SHA__: JSON.stringify(buildSha),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  plugins: [
    react(),
    {
      name: "serve-data",
      transformIndexHtml(html) {
        return fillYears(html);
      },
      configureServer(server) {
        server.middlewares.use(serveDataMiddleware());
      },
    },
  ],
  base: "./",
  server: {
    fs: {
      allow: ["."],
    },
    allowedHosts: [".trycloudflare.com"],
  },
});
