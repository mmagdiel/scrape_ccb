// scrape-ccb.js
// npm i playwright
// node scrape-ccb.js

const { chromium } = require("playwright");
const fs = require("fs");

const START_URL = "https://negocios.ccb.org.co/2-directorio-de-empresas";
const OUT_JSON = "ccb_empresas.json";
const PAGE_SIZE = 20;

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

async function detectTotalPages(page) {
  await page.waitForSelector("#js-product-list nav.pagination", {
    timeout: 60000,
  });

  // 1) Intento principal: máximo page= encontrado en links de paginación
  const maxFromLinks = await page.evaluate(() => {
    const links = Array.from(
      document.querySelectorAll(
        '#js-product-list nav.pagination a.js-search-link[href*="page="]',
      ),
    );

    let max = 1;
    for (const a of links) {
      // Ignora explícitamente "next"
      if (a.getAttribute("rel") === "next") continue;

      const href = a.getAttribute("href") || "";
      const m = href.match(/[?&]page=(\d+)/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  });

  if (maxFromLinks && maxFromLinks > 1) return maxFromLinks;

  // 2) Fallback: calcular desde "Mostrar 1-20 of 4482 Empresas"
  const totalItems = await page.evaluate(() => {
    const nav = document.querySelector("#js-product-list nav.pagination");
    if (!nav) return null;
    const txt = nav.textContent || "";
    // soporta "of 4482" (inglés) y por si cambia a "de 4482"
    const m = txt.match(/\b(?:of|de)\s+(\d+)\b/i);
    return m ? Number(m[1]) : null;
  });

  if (totalItems) return Math.ceil(totalItems / PAGE_SIZE);

  return 1;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const results = [];
  const seen = new Set();

  await page.goto(START_URL, { waitUntil: "domcontentloaded" });

  const totalPages = await detectTotalPages(page);
  console.log(`Total páginas detectadas: ${totalPages}`);

  for (let p = 1; p <= totalPages; p += 1) {
    const url = p === 1 ? START_URL : `${START_URL}?page=${p}`;

    await page.goto(url, { waitUntil: "domcontentloaded" });

    // Espera a que el rel=next apunte a la página correcta (sirve como señal de que
    // la paginación corresponde a la página actual y no quedó “vieja”)
    if (p < totalPages) {
      await page.waitForFunction(
        (expectedNext) => {
          const a = document.querySelector(
            '#js-product-list nav.pagination a[rel="next"]',
          );
          if (!a) return true; // en última página puede no existir
          const href = a.getAttribute("href") || "";
          return href.includes(`page=${expectedNext}`);
        },
        p + 1,
        { timeout: 60000 },
      );
    }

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

    fs.writeFileSync(OUT_JSON, JSON.stringify(results, null, 2), "utf8");
  }

  await browser.close();
  console.log(`Listo. Guardado en: ${OUT_JSON} (únicos: ${results.length})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});