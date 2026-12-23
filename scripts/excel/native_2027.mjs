// Finish only the Excel-specific settings omitted by the authoring library:
// hidden workings, cross-sheet validation names, filters and print layouts.
// Do not rewrite spreadsheet formulas or cached scores during packaging.
import { readFile, writeFile } from "node:fs/promises";
import { JSZip, XML } from "./runtime_2027.mjs";
import { SCHOOLS } from "./app_2027.mjs";
import { FRONT, REFERENCE } from "./views_2027.mjs";

function filterFor(name, { programmes, stats, history }) {
  if (name === REFERENCE) return "A5:Z" + (5 + programmes.length);
  if (name === "Retake 扣分") return "A6:E" + (6 + programmes.filter(p => p.retake || p.entry_retake).length);
  if (name === stats.sheet || name === history.sheet) return "A1:P" + (name === stats.sheet ? stats : history).rows.length;
  const count = programmes.filter(p => SCHOOLS[p.institution] === name).length;
  return count ? "A5:T" + (5 + count) : null;
}

function validationNames(text, names) {
  // Excel requires a defined name when the dropdown comes from a different
  // sheet. The same name can serve all four code selectors.
  return text.replace(/<x:formula1>('選單'!\$[A-Z]+\$\d+:\$[A-Z]+\$\d+)<\/x:formula1>/g, (_, range) => {
    if (!names.has(range)) names.set(range, "Choices_" + (names.size + 1));
    return `<x:formula1>${names.get(range)}</x:formula1>`;
  }).replace(/<x:dataValidation type=/g,
    '<x:dataValidation allowBlank="1" showErrorMessage="1" errorTitle="JUPAS Cal" error="請從選單選擇或輸入指定範圍的數值。 Use the dropdown or enter a valid grade." type=');
}

export async function finishXlsx(path, model) {
  const zip = await JSZip.loadAsync(await readFile(path));
  const book = XML.xml2js(await zip.file("xl/workbook.xml").async("string"), { compact: true });
  const data = book["x:workbook"];
  const sheets = data["x:sheets"]["x:sheet"];
  const names = new Map();
  const titles = [];
  for (const [i, node] of sheets.entries()) {
    const name = node._attributes.name;
    if (!FRONT.includes(name)) {
      node._attributes.state = "hidden";
      continue;
    }
    if (FRONT[i] !== name) throw new Error("Unexpected worksheet order " + name);
    const part = `xl/worksheets/sheet${i + 1}.xml`;
    let xml = await zip.file(part).async("string");
    const filter = filterFor(name, model);
    const zoom = name === "主頁" ? 80 : 90;
    xml = xml.replace("<x:sheetView ", `<x:sheetView zoomScale="${zoom}" zoomScaleNormal="100" `);
    if (filter) {
      xml = xml.replace("</x:sheetData>", `</x:sheetData><x:autoFilter ref="${filter}"/>`);
      titles.push({ _attributes: { name: "_xlnm.Print_Titles", localSheetId: String(i) },
        _text: `'${name}'!$1:$${filter.match(/^A(\d+)/)[1]}` });
    }
    if (name === "主頁" || name === "All in One") xml = validationNames(xml, names);
    if (name === "主頁") xml = xml.replace(/(<x:col min="20" max="20"[^>]*hidden=)"0"/, '$1"1"');
    const format = name === "All in One" ? "portrait" : "landscape";
    xml = xml.replace("</x:sheetPr>", '<x:pageSetUpPr fitToPage="1"/></x:sheetPr>')
      .replace(/<x:pageMargins [^>]*\/>/, '<x:printOptions horizontalCentered="1"/><x:pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.15" footer="0.15"/>')
      .replace("</x:worksheet>", `<x:pageSetup orientation="${format}" paperSize="9" fitToWidth="1" fitToHeight="${filter ? 0 : 1}"/></x:worksheet>`);
    zip.file(part, xml);
  }
  if (!names.size) throw new Error("Missing validation source ranges");
  data["x:definedNames"] = { "x:definedName": [...names].map(([range, name]) => ({
    _attributes: { name }, _text: range,
  })).concat(titles) };
  data["x:calcPr"] = { _attributes: { calcMode: "auto", fullCalcOnLoad: "1" } };
  zip.file("xl/workbook.xml", XML.js2xml(book, { compact: true }));
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
