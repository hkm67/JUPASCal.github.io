// The calculator site is buildable without any of the spreadsheet tools.
// Only serve the exact bytes that passed the full workbook audit.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scoringFingerprint } from "./scoring_inputs.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = join(root, "build/2027");
const download = join(root, "downloads/2027");
export const workbookName = "2027-JUPAS-Cal.xlsx";
export const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const file = join(folder, workbookName);
const receipt = join(folder, "verified.json");
const hash = buffer => createHash("sha256").update(buffer).digest("hex");

export function workbookInputs() {
  const scripts = readdirSync(join(root, "scripts/excel"))
    .filter(s => s.includes("_2027") && s.endsWith(".mjs")).sort();
  const version = readFileSync(join(root, "data/processed/JUPAS_2027_Unified_Data.version"), "utf8").trim();
  const fingerprint = scoringFingerprint("2027", [
    "src/lib/subjectsI18n.ts", "scripts/excel/test_students.json",
    ...scripts.map(s => "scripts/excel/" + s),
  ]);
  return { version, fingerprint };
}

export function workbookReceipt(content = readFileSync(file)) {
  return { ...workbookInputs(), sha256: hash(content) };
}

function verifiedCopy(directory) {
  try {
    const stamp = JSON.parse(readFileSync(join(directory, "verified.json"), "utf8"));
    const content = readFileSync(join(directory, workbookName));
    const current = workbookReceipt(content);
    if (Object.keys(current).every(k => current[k] === stamp?.[k])) return { content, stamp };
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  }
  return null;
}

// A clean Pages build has no local build/ directory or spreadsheet dependencies.
// Both locations use the same checks. A stale file never overrides a valid one.
export function verifiedWorkbook(directories = [folder, download]) {
  for (const directory of directories) {
    const result = verifiedCopy(directory);
    if (result) return result.content;
  }
  return null;
}

export function prepareWorkbook(source = folder, destination = download) {
  // Only copy a successfully verified *local* export. Never reuse a previously
  // packaged copy as evidence that a newly generated workbook passed its tests.
  const result = verifiedCopy(source);
  if (!result) throw new Error("Missing or stale local workbook. Run npm run audit:workbook:2027 -- --all-levels.");
  mkdirSync(destination, { recursive: true });
  for (const [name, bytes] of [[workbookName, result.content], ["verified.json", JSON.stringify(result.stamp, null, 2) + "\n"]]) {
    const path = join(destination, name);
    const temp = path + "." + process.pid;
    try {
      writeFileSync(temp, bytes);
      renameSync(temp, path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  if (!verifiedCopy(destination)?.content.equals(result.content)) throw new Error("Packaged workbook failed verification.");
  return result.stamp;
}

export function workbookPage(available) {
  return readFileSync(join(root, "scripts/excel/download_2027.html"), "utf8")
    .replace("{{download}}", available
      ? `<a class="button" download href="./${workbookName}">下載 Excel <span lang="en">Download .xlsx</span></a>`
      : '<p>這個版本暫未提供試算表。<br><span lang="en">The workbook is unavailable in this build.</span></p>');
}

export function bundleWorkbook(output) {
  const content = verifiedWorkbook();
  if (!content && process.env.JUPAS_REQUIRE_WORKBOOK === "1") {
    throw new Error("Missing or stale 2027 workbook. Run npm run workbook:2027 and npm run audit:workbook:2027.");
  }
  writeFileSync(join(output, "index.html"), workbookPage(Boolean(content)));
  if (content) writeFileSync(join(output, workbookName), content);
  else rmSync(join(output, workbookName), { force: true });
  console.log(content ? "Included the verified 2027 workbook." : "No verified workbook for this build.");
}

async function main() {
  const { spawnSync } = await import("node:child_process");
  const { homedir } = await import("node:os");
  const { parseArgs } = await import("node:util");
  const node = process.env.JUPAS_EXCEL_NODE || (process.env.JUPAS_EXCEL_MODULES
    ? process.execPath : join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"));
  const command = process.argv[2];
  if (command === "prepare" && process.argv.length === 3) {
    const stamp = prepareWorkbook();
    console.log(`Prepared downloads/2027/${workbookName} and verified.json for ${stamp.version}`);
    return;
  }
  if (!["build", "verify"].includes(command)) throw new Error("Expected build, verify or prepare");
  // A partial or filtered audit must never qualify a workbook for distribution.
  const { values } = parseArgs({ args: process.argv.slice(3), options: command === "build"
    ? { previews: { type: "boolean" } }
    : { jobs: { type: "string", default: "3" }, "all-levels": { type: "boolean" } } });
  const flags = command === "build" ? (values.previews ? ["--previews"] : [])
    : ["--jobs=" + values.jobs, "--seed=2027", "--random=96", ...(values["all-levels"] ? ["--all-levels"] : [])];
  const inspect = command === "build" ? workbookInputs : workbookReceipt;
  const before = inspect();
  rmSync(receipt, { force: true });
  const child = spawnSync(node, ["--max-old-space-size=8192", `scripts/excel/${command}_2027_excel.mjs`, ...flags],
    { cwd: root, stdio: "inherit" });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`Workbook ${command} failed (${child.signal ?? child.status})`);
  if (JSON.stringify(before) !== JSON.stringify(inspect())) throw new Error("Workbook inputs changed. Run the checks again.");
  if (command === "verify") {
    const temp = receipt + "." + process.pid;
    writeFileSync(temp, JSON.stringify(before, null, 2) + "\n");
    renameSync(temp, receipt);
    console.log(`Verified ${workbookName} for data version ${before.version}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
