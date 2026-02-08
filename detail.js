// enrich-ccb.js
// Lee una colección [{ name, url }, ...] (por defecto: ccb_empresas.json)
// Visita cada ficha y extrae con selectores "reales" (según tu HTML):
// - imageUrl: #product-description-short-<id> img (primer img) o cover del JSON embebido
// - description: texto dentro de .description-short (sin el bloque de botones)
// - nit: .product-reference (label "NIT") + span
// - whatsapp: botón .whatsapp-button (sacado de onclick window.open('https://wa.me/..'))
// - email: botón .mail-button (sacado de onclick mailto:...)
// - commercialInfo: contenido del tab #extra-0 (Información Comercial)
//
// npm i playwright
// node enrich-ccb.js
//
// Salidas:
// - ccb_empresas_enriched.json
// - ccb_empresas_enriched.ndjson (checkpoint / reanudar)

const { chromium } = require("playwright");
const fs = require("fs");

const INPUT_JSON = "ccb_empresas.json";
const OUT_JSON = "ccb_empresas_enriched.json";
const OUT_NDJSON = "ccb_empresas_enriched.ndjson";

const CONCURRENCY = 4;
const TIMEOUT_MS = 60000;

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

function loadNdjsonMap(path) {
  if (!fs.existsSync(path)) return new Map();
  const lines = fs
    .readFileSync(path, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const map = new Map();
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj?.url) map.set(obj.url, obj);
    } catch {
      // ignore bad line
    }
  }
  return map;
}

function appendNdjson(path, obj) {
  fs.appendFileSync(path, `${JSON.stringify(obj)}\n`, "utf8");
}

async function extractCompanyData(page) {
  await page.waitForSelector("#main.product-detail", { timeout: TIMEOUT_MS });
  await page.waitForTimeout(150);

  return await page.evaluate(() => {
    const norm = (s) =>
      (s ?? "")
        .toString()
        .replace(/\s+/g, " ")
        .trim();

    const parseOnclickUrl = (onclick) => {
      if (!onclick) return null;
      // window.open('https://wa.me/3153417014', '_blank', ...)
      const m = onclick.match(/window\.open\(\s*'([^']+)'/i);
      return m ? m[1] : null;
    };

    const parseMailtoFromOnclick = (onclick) => {
      if (!onclick) return null;
      // window.location.href='mailto:tribuleathershoes@gmail.com';
      const m = onclick.match(/mailto:([^'";\s?]+)/i);
      return m ? m[1] : null;
    };

    // -------- Title (por si quieres validar vs input) --------
    const title =
      norm(document.querySelector("h1.product-detail-name")?.textContent) ||
      null;

    // -------- Description + logo image dentro de description-short --------
    const descRoot = document.querySelector(".description-short");
    let description = null;
    let imageUrl = null;

    if (descRoot) {
      imageUrl =
        descRoot.querySelector("img")?.getAttribute("src") ||
        descRoot.querySelector("img")?.src ||
        null;

      // Clonamos para quitar el bloque de botones antes de sacar texto
      const clone = descRoot.cloneNode(true);

      // quita botones/center
      clone.querySelectorAll(".button-container, center, button").forEach((n) =>
        n.remove(),
      );

      description = norm(clone.textContent) || null;
    }

    // -------- NIT --------
    let nit = null;
    const refs = Array.from(document.querySelectorAll(".product-reference"));
    for (const ref of refs) {
      const label = norm(ref.querySelector("label")?.textContent).toLowerCase();
      if (label === "nit") {
        nit = norm(ref.querySelector("span")?.textContent) || null;
        break;
      }
    }

    // -------- WhatsApp (desde botón) --------
    const waBtn = document.querySelector("button.whatsapp-button");
    const waUrl = parseOnclickUrl(waBtn?.getAttribute("onclick")) || null;

    const waNumber = (() => {
      if (!waUrl) return null;
      const m = waUrl.match(/wa\.me\/(\d{7,15})/);
      return m ? m[1] : null;
    })();

    // -------- Email (desde botón mail) --------
    const mailBtn = document.querySelector("button.mail-button");
    const email =
      parseMailtoFromOnclick(mailBtn?.getAttribute("onclick")) || null;

    // -------- Información comercial --------
    // En tu HTML: <div class="tab-pane ... " id="extra-0"> ... <br> ... </div>
    const commercialInfo =
      norm(document.querySelector("#extra-0")?.innerText) || null;

    // -------- Fallback de imagen: cover en data-product (JSON grande) --------
    // Si no existe img en description-short, intentamos del atributo data-product
    if (!imageUrl) {
      const details = document.querySelector("#product-details");
      const raw = details?.getAttribute("data-product");
      if (raw) {
        try {
          const obj = JSON.parse(raw);
          imageUrl =
            obj?.cover?.bySize?.large_default?.url ||
            obj?.cover?.bySize?.home_default?.url ||
            obj?.cover?.large?.url ||
            obj?.cover?.medium?.url ||
            null;
        } catch {
          // ignore
        }
      }
    }

    return {
      title, // el h1 real de la página
      imageUrl: imageUrl ? norm(imageUrl) : null,
      description,
      nit,
      whatsapp: {
        url: waUrl ? norm(waUrl) : null,
        number: waNumber ? norm(waNumber) : null,
      },
      email: email ? norm(email) : null,
      commercialInfo,
    };
  });
}

async function run() {
  const input = readJson(INPUT_JSON);
  const done = loadNdjsonMap(OUT_NDJSON);

  const queue = input.slice();
  const results = [];

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();

  const workers = Array.from({ length: CONCURRENCY }, (_, idx) => (async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT_MS);

    while (queue.length) {
      const item = queue.shift();
      if (!item) break;

      const { name, url } = item;

      if (done.has(url)) {
        results.push(done.get(url));
        continue;
      }

      try {
        await page.goto(url, { waitUntil: "domcontentloaded" });

        const extracted = await extractCompanyData(page);

        const record = {
          name, // del listado
          url, // visitada
          ...extracted,
        };

        appendNdjson(OUT_NDJSON, record);
        results.push(record);

        console.log(`[${idx}] OK ${url}`);
      } catch (err) {
        const record = {
          name,
          url,
          error: String(err?.message || err),
        };
        appendNdjson(OUT_NDJSON, record);
        results.push(record);

        console.error(`[${idx}] FAIL ${url} -> ${record.error}`);
      }
    }

    await page.close();
  })());

  await Promise.all(workers);

  await context.close();
  await browser.close();

  // Consolidar: si una URL aparece más de una vez (reanudar), nos quedamos con la última
  const byUrl = new Map();
  for (const r of results) byUrl.set(r.url, r);

  const final = Array.from(byUrl.values());
  fs.writeFileSync(OUT_JSON, JSON.stringify(final, null, 2), "utf8");

  console.log(`Listo. Registros: ${final.length}`);
  console.log(`Salida JSON: ${OUT_JSON}`);
  console.log(`Checkpoint NDJSON: ${OUT_NDJSON}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});