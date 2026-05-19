const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "records.json");

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const fields = ["yemeksepeti", "trendyol", "getir", "card", "cash"];

ensureDataFile();

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (parsed.pathname === "/api/records") {
      if (req.method === "OPTIONS") {
        sendJson(res, 204, {});
        return;
      }
      await handleRecords(req, res);
      return;
    }

    serveStatic(parsed.pathname, res);
  } catch (error) {
    sendJson(res, 500, { error: "Sunucu hatası", detail: error.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Beylerbeyi dashboard: http://localhost:${PORT}`);
  console.log(`Mobil deneme icin ayni Wi-Fi'da: http://BILGISAYAR_IP:${PORT}`);
});

async function handleRecords(req, res) {
  if (req.method === "GET") {
    sendJson(res, 200, { records: readRecords() });
    return;
  }

  if (req.method === "POST" || req.method === "PUT") {
    const body = await readBody(req);
    const payload = JSON.parse(body || "{}");
    const input = Array.isArray(payload) ? payload : payload.records;
    if (!Array.isArray(input)) {
      sendJson(res, 400, { error: "records dizisi bekleniyor" });
      return;
    }

    const records = input.map(normalizeRecord).filter((record) => record.date).sort((a, b) => a.date.localeCompare(b.date));
    writeRecords(records);
    sendJson(res, 200, { ok: true, count: records.length, records });
    return;
  }

  sendJson(res, 405, { error: "Method desteklenmiyor" });
}

function serveStatic(requestPath, res) {
  const cleanPath = decodeURIComponent(requestPath === "/" ? "/index.html" : requestPath);
  const filePath = path.normalize(path.join(ROOT, cleanPath));

  if (!filePath.startsWith(ROOT) || filePath.includes(`${path.sep}data${path.sep}`)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendText(res, 404, "Not found");
      return;
    }
    const type = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(content);
  });
}

function ensureDataFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    writeRecords(readSeedRecords());
  }
}

function readRecords() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data) ? data.map(normalizeRecord).filter((record) => record.date).sort((a, b) => a.date.localeCompare(b.date)) : [];
  } catch {
    return [];
  }
}

function writeRecords(records) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(records, null, 2)}\n`);
  fs.renameSync(tempFile, DATA_FILE);
}

function readSeedRecords() {
  const seedFile = path.join(ROOT, "seed-data.js");
  if (!fs.existsSync(seedFile)) return [];
  const seedSource = fs.readFileSync(seedFile, "utf8");
  const match = seedSource.match(/window\.HISTORICAL_DATA_TSV\s*=\s*(.*);\s*$/s);
  if (!match) return [];
  const tsv = JSON.parse(match[1]);
  return parseTable(tsv).sort((a, b) => a.date.localeCompare(b.date));
}

function parseTable(text) {
  const parsed = [];
  text.split(/\n+/).forEach((row) => {
    const cols = row.includes("\t") ? row.split("\t").map((cell) => cell.trim()) : row.split(/\s{2,}/).map((cell) => cell.trim());
    if (!/^\d{2}\.\d{2}\.\d{4}$/.test(cols[0] || "")) return;
    if (cols.some((cell) => /BAYRAM|TATIL|KAPALI/i.test(cell))) return;
    const record = normalizeRecord({
      date: parseTurkishDate(cols[0]),
      yemeksepeti: parseMoney(cols[1]),
      trendyol: parseMoney(cols[2]),
      getir: parseMoney(cols[3]),
      card: parseMoney(cols[4]),
      cash: parseMoney(cols[5]),
    });
    if (record.total > 0) parsed.push(record);
  });
  return parsed;
}

function normalizeRecord(record) {
  const clean = {
    date: record.date || record.tarih,
    yemeksepeti: Number(record.yemeksepeti || 0),
    trendyol: Number(record.trendyol || 0),
    getir: Number(record.getir || 0),
    card: Number(record.card ?? record.kkart ?? 0),
    cash: Number(record.cash ?? record.nakit ?? 0),
  };
  clean.total = fields.reduce((total, field) => total + clean[field], 0);
  return clean;
}

function parseMoney(value) {
  if (value == null) return 0;
  const text = String(value).replace(/TRY/gi, "").replace(/\s/g, "").trim();
  if (!text || /[a-zA-Z]/.test(text)) return 0;
  const number = Number(text.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? number : 0;
}

function parseTurkishDate(value) {
  const [day, month, year] = value.split(".");
  return `${year}-${month}-${day}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5_000_000) {
        req.destroy();
        reject(new Error("Istek cok buyuk"));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(status === 204 ? "" : JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}
