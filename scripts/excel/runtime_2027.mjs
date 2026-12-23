// Keep the Excel authoring runtime separate from the deployed application's
// dependencies. Nothing in the workbook needs Node, a macro or a web service.
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync, symlinkSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const modules = resolve(process.env.JUPAS_EXCEL_MODULES ??
  join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules"));
function dependencyPaths(names) {
  const temp = mkdtempSync(join(tmpdir(), "jupas-2027-"));
  try {
    symlinkSync(modules, join(temp, "node_modules"), "junction");
    const external = createRequire(join(temp, "loader.mjs"));
    return names.map(name => pathToFileURL(external.resolve(name)));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const [zip, xml] = dependencyPaths(["jszip", "xml-js"]);
export const loadAuthoringTool = () => import(dependencyPaths(["@oai/artifact-tool"])[0]);
export const { default: JSZip } = await import(zip);
export const { default: XML } = await import(xml);
