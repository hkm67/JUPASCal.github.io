// A self-contained file for local review. Never write to dist or public.
import { build } from "esbuild";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { buildDefines } from "./utils/build_defines.mjs";

const file = "build/jupas-2027-offline/catalogue_2027.json";
const catalogue = JSON.parse(readFileSync(file, "utf8"));
const { entry, programmes } = catalogue;
if (entry !== 2027 || !programmes.length) throw new Error("Rebuild the 2027 catalogue first");
const out = "build/preview-2027";
const { outputFiles } = await build({
  entryPoints: ["src/preview2027/main.tsx"], bundle: true, minify: true, write: false,
  outdir: out, jsx: "automatic", target: "es2022",
  define: { ...buildDefines, __ADMISSION_CYCLE__: JSON.stringify(String(entry)),
            __PROGRAMME_COUNT__: String(programmes.length), "process.env.NODE_ENV": '"production"' },
});
const js = outputFiles.find(f => f.path.endsWith(".js")).text.replace(/<\/script/gi, "<\\/script");
const css = outputFiles.find(f => f.path.endsWith(".css")).text;
const data = JSON.stringify(catalogue).replaceAll("<", "\\u003c");
mkdirSync(out, { recursive: true });
writeFileSync(out + "/index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>JUPASCal · 2027 entry preview</title>
<style>${css}</style></head><body><div id="root"></div>
<script type="application/json" id="catalogue">${data}</script><script>${js}</script></body></html>`);
console.log(`Local 2027 preview with ${programmes.length} programmes in ${out}/index.html`);
