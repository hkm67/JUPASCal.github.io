// Generate the offline calculator from the same unified data as the 2027 app.
// See WORKBOOK_2027.md for the runtime and the independent recalculation check.
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, assertCurrentData, readProgrammes } from "./app_2027.mjs";
import { buildModel } from "./model_2027.mjs";
import { finishXlsx } from "./native_2027.mjs";
import { loadAuthoringTool } from "./runtime_2027.mjs";
import { col } from "./tables_2027.mjs";
import { FRONT, printRange, renderFront, renderLists } from "./views_2027.mjs";

const scratch = join(ROOT, "build/2027-qa/excel");
const output = join(ROOT, "build/2027/2027-JUPAS-Cal.xlsx");
const previews = process.argv.includes("--previews");
const progress = message => console.log("[" + Math.round(process.uptime()) + "s] " + message);

function writeTable(sheet, grid) {
  const width = Math.max(...grid.rows.map(row => row.length));
  const matrix = grid.rows.map(row => [...row, ...Array(width - row.length).fill(null)]);
  sheet.showGridLines = false;
  sheet.getRangeByIndexes(0, 0, matrix.length, width).write(matrix);
  const head = sheet.getRangeByIndexes(0, 0, 1, width);
  head.format = { fill: "#6C284A", font: { name: "Arial", size: 10, bold: true, color: "#FFFFFF" },
    wrapText: true, verticalAlignment: "center", rowHeight: 38 };
  head.format.columnWidth = 16;
  sheet.getRange("A1").format.columnWidth = 21;
  if (["Weights", "Points", "選單", "Input"].includes(sheet.name)) {
    sheet.getRange("B1:D1").format.columnWidth = 44;
  }
  if (sheet.name === "A123") sheet.getRange("C1:D1").format.columnWidth = 60;
  sheet.freezePanes.freezeRows(1);
}

async function inspect(book, tables) {
  for (const range of ["主頁!F14:Q17", "All in One!B7:L10", "A123!A1:Q3", "計分版!A1:T3"]) {
    const result = await book.inspect({ kind: "table", range, include: "values,formulas",
      maxChars: 1800, tableMaxRows: 3, tableMaxCols: 12, tableMaxCellChars: 64 });
    await writeFile(join(scratch, range.split("!")[0] + ".ndjson"), result.ndjson);
  }
  const errors = await book.inspect({ kind: "match",
    searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!",
    options: { useRegex: true, maxResults: 100 }, maxChars: 10000 });
  await writeFile(join(scratch, "errors.ndjson"), errors.ndjson);
  if (/#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!)/.test(errors.ndjson)) {
    throw new Error("Formula errors detected. See " + join(scratch, "errors.ndjson"));
  }
  if (previews) {
    for (const name of [...FRONT, ...tables.map(g => g.sheet)]) {
      const grid = tables.find(g => g.sheet === name);
      const range = grid ? `A1:${col(Math.min(12, grid.rows[0].length))}${Math.min(10, grid.rows.length)}` : printRange(name);
      const rendered = await book.render({ sheetName: name, range, scale: 1, format: "png" });
      await writeFile(join(scratch, name + ".png"), new Uint8Array(await rendered.arrayBuffer()));
    }
  }
}

async function build() {
  await mkdir(scratch, { recursive: true });
  const { Workbook, SpreadsheetFile } = await loadAuthoringTool();
  const model = buildModel(readProgrammes());
  const grids = [model.menu, model.inputs, ...model.tables, model.result];
  const book = Workbook.create();
  for (const name of [...FRONT, ...grids.map(g => g.sheet)]) book.worksheets.add(name);
  for (const grid of grids) {
    progress(`Writing ${grid.sheet}`);
    writeTable(book.worksheets.getItem(grid.sheet), grid);
  }
  progress("Writing student sheets");
  renderFront(book, model);
  renderLists(book, model);
  progress("Recalculating");
  book.recalculate();
  progress("Checking");
  await inspect(book, grids);
  progress("Exporting");
  const file = await SpreadsheetFile.exportXlsx(book);
  const temporary = join(scratch, `pending-${process.pid}.xlsx`);
  await file.save(temporary);
  await finishXlsx(temporary, model);
  await mkdir(join(ROOT, "build/2027"), { recursive: true });
  assertCurrentData();
  await rename(temporary, output);
  await rm(temporary + ".inspect.ndjson", { force: true });
  progress(`Generated ${model.programmes.length} programmes in ${output}`);
}

await build();
