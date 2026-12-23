// Exercise Vite's development middleware on ephemeral loopback servers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createServer } from "vite";
import { verifiedWorkbook, workbookName } from "./utils/workbook_2027.mjs";

for (const year of ["2026", "2027"]) {
  test(`Vite serves the ${year} Excel page and current data`, async t => {
    const previous = process.env.JUPAS_CYCLE;
    process.env.JUPAS_CYCLE = year;
    t.after(() => {
      if (previous === undefined) delete process.env.JUPAS_CYCLE;
      else process.env.JUPAS_CYCLE = previous;
    });
    const server = await createServer({
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      logLevel: "error",
    });
    t.after(() => server.close());
    await server.listen();
    const url = "http://127.0.0.1:" + server.httpServer.address().port;
    const card = await fetch(`${url}/og-image.png?v=${year}`);
    assert.equal(card.headers.get("Content-Type"), "image/png");
    assert.ok(readFileSync(`src/assets/og-image-${year}.png`).equals(Buffer.from(await card.arrayBuffer())));
    const home = await (await fetch(url)).text();
    assert.equal(home.split("og-image.png?v=" + year).length - 1, 2);
    const excel = await fetch(url + "/excel");
    assert.equal(excel.url, url + "/excel/");
    assert.equal(excel.status, 200);
    const page = await excel.text();
    assert.equal(page, await (await fetch(url + "/excel/index.html")).text());
    const bytes = year === "2027" && verifiedWorkbook();
    if (year === "2026") {
      assert.match(page, /1drv\.ms/);
      assert.ok(!page.includes(workbookName));
    } else {
      assert.doesNotMatch(page, /1drv\.ms/);
      assert.match(page, /2027/);
      assert.equal(page.includes(workbookName), Boolean(bytes));
    }
    const response = await fetch(url + "/excel/" + workbookName);
    if (bytes) {
      assert.equal(response.status, 200);
      assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())));
    } else assert.equal(response.status, 404);
    const path = "data/processed/JUPAS_" + year + "_Unified_Data.json";
    const programmes = await fetch(url + "/" + path);
    assert.match(programmes.headers.get("Content-Type"), /application\/json/);
    assert.ok(readFileSync(path).equals(Buffer.from(await programmes.arrayBuffer())));
  });
}
