// export-to-excel.js
// Convierte tu colección JSON (array de objetos) a un archivo Excel .xlsx
//
// Requisitos:
//   npm i exceljs
//
// Uso:
//   node export-to-excel.js
//
// Entrada:
//   ccb_empresas_enriched.json  (ajusta INPUT si tu archivo se llama distinto)
//
// Salida:
//   marketing_companies.xlsx

const ExcelJS = require("exceljs");
const fs = require("fs");

const INPUT = "ccb_empresas_enriched.json";
const OUTPUT = "marketing_companies.xlsx";

function safeString(v) {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

(async () => {
  if (!fs.existsSync(INPUT)) {
    throw new Error(`No encuentro el archivo de entrada: ${INPUT}`);
  }

  const data = JSON.parse(fs.readFileSync(INPUT, "utf8"));
  if (!Array.isArray(data)) {
    throw new Error("El JSON de entrada debe ser un array de objetos.");
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Playwright Scraper Export";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Companies", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: "Name (List)", key: "name", width: 28 },
    { header: "Title (Page)", key: "title", width: 28 },
    { header: "URL", key: "url", width: 55 },
    { header: "Image URL", key: "imageUrl", width: 55 },
    { header: "Description", key: "description", width: 70 },
    { header: "NIT", key: "nit", width: 18 },
    { header: "WhatsApp URL", key: "whatsappUrl", width: 35 },
    { header: "WhatsApp Number", key: "whatsappNumber", width: 18 },
    { header: "Email", key: "email", width: 28 },
    { header: "Commercial Info", key: "commercialInfo", width: 70 },
  ];

  for (const row of data) {
    sheet.addRow({
      name: safeString(row.name),
      title: safeString(row.title),
      url: safeString(row.url),
      imageUrl: safeString(row.imageUrl),
      description: safeString(row.description),
      nit: safeString(row.nit),
      whatsappUrl: safeString(row.whatsapp?.url),
      whatsappNumber: safeString(row.whatsapp?.number),
      email: safeString(row.email),
      commercialInfo: safeString(row.commercialInfo),
    });
  }

  // Formato: wrap text para columnas largas
  const wrapCols = ["C", "D", "E", "J"]; // URL, Image, Description, Commercial Info
  for (const col of wrapCols) {
    sheet.getColumn(col).alignment = {
      vertical: "top",
      horizontal: "left",
      wrapText: true,
    };
  }

  // Hipervínculos (URL e Image URL)
  for (let i = 2; i <= sheet.rowCount; i += 1) {
    const urlCell = sheet.getCell(`C${i}`);
    const imgCell = sheet.getCell(`D${i}`);

    if (typeof urlCell.value === "string" && urlCell.value.startsWith("http")) {
      urlCell.value = { text: urlCell.value, hyperlink: urlCell.value };
      urlCell.font = { color: { argb: "FF1A73E8" }, underline: true };
    }

    if (typeof imgCell.value === "string" && imgCell.value.startsWith("http")) {
      imgCell.value = { text: imgCell.value, hyperlink: imgCell.value };
      imgCell.font = { color: { argb: "FF1A73E8" }, underline: true };
    }
  }

  // Encabezado en negrita
  sheet.getRow(1).font = { bold: true };

  await workbook.xlsx.writeFile(OUTPUT);
  console.log(`Excel creado: ${OUTPUT} (filas: ${data.length})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});