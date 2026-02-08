// scrape-ccb.js
// npm i playwright
// node scrape-ccb.js

const { chromium } = require("playwright");
const fs = require("fs");

const START_URL = "https://negocios.ccb.org.co/2-directorio-de-empresas";
const OUT_JSON = "ccb_empresas.json";

async function extractItemList(page) {
  await page.waitForSelector("#js-product-list", { timeout: 60000 });

  return await page.evaluate(() => {
    const scripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
    );

    const objects = scripts
      .map((s) => {
        try {
          return JSON.parse(s.textContent);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    const itemList = objects.find((o) => o?.["@type"] === "ItemList");
    const list = itemList?.itemListElement || [];

    return list
      .map((it) => ({ name: it.name, url: it.url }))
      .filter((x) => x?.name && x?.url);
  });
}

async function getTotalPages(page) {
  await page.waitForSelector("#js-product-list nav.pagination", {
    timeout: 60000,
  });

  // En tu HTML aparece un link directo a la última página (225).
  const last = await page
    .locator('#js-product-list nav.pagination a.js-search-link[href*="page="]')
    .last()
    .getAttribute("href");

  const m = last?.match(/[?&]page=(\d+)/);
  return m ? Number(m[1]) : 1;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const results = [];
  const seen = new Set();

  await page.goto(START_URL, { waitUntil: "domcontentloaded" });

  const totalPages = await getTotalPages(page);
  console.log(`Total páginas detectadas: ${totalPages}`);

  for (let p = 1; p <= totalPages; p += 1) {
    const url =
      p === 1 ? START_URL : `${START_URL}?page=${encodeURIComponent(p)}`;

    await page.goto(url, { waitUntil: "domcontentloaded" });

    const items = await extractItemList(page);
    for (const it of items) {
      if (!seen.has(it.url)) {
        seen.add(it.url);
        results.push(it);
      }
    }

    console.log(
      `Página ${p}/${totalPages}: +${items.length} (total únicos: ${results.length})`,
    );

    // checkpoint por si falla
    fs.writeFileSync(OUT_JSON, JSON.stringify(results, null, 2), "utf8");
  }

  await browser.close();
  console.log(`Listo. Guardado en: ${OUT_JSON} (únicos: ${results.length})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});