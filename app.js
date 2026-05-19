const STORAGE_KEY = "beylerbeyi-profiteerol-income-v1";
const SEED_KEY = "beylerbeyi-profiteerol-income-seeded-v1";
const API_BASE = window.API_BASE_URL || "";
const monthlyTarget = 600000;
const fields = ["yemeksepeti", "trendyol", "getir", "card", "cash"];
const channels = {
  yemeksepeti: { name: "Yemeksepeti", color: "#c8102e" },
  trendyol: { name: "Trendyol", color: "#7950f2" },
  getir: { name: "Getir", color: "#15aabf" },
  card: { name: "Kredi Kartı", color: "#228be6" },
  cash: { name: "Nakit", color: "#0ca678" },
};
const monthNames = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const dayNames = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

const form = document.querySelector("#incomeForm");
const dateInput = document.querySelector("#date");
const liveTotal = document.querySelector("#liveTotal");
const tableMonth = document.querySelector("#tableMonth");
const syncStatus = document.querySelector("#syncStatus");
let records = loadRecords();
let selectedMonth = getAllMonths()[0] || toMonthInput(new Date());
let backendAvailable = false;
let syncTimer = 0;

init();

function init() {
  dateInput.value = toDateInput(new Date());
  bindEvents();
  renderAll();
  syncFromBackend();
}

function bindEvents() {
  document.querySelectorAll(".bottom-nav button").forEach((button) => {
    button.addEventListener("click", () => showTab(button.dataset.tab));
  });
  form.addEventListener("input", updateLiveTotal);
  form.addEventListener("submit", saveFormRecord);
  tableMonth.addEventListener("change", () => {
    selectedMonth = tableMonth.value;
    renderTable();
  });
  document.querySelector("#exportCsv").addEventListener("click", exportCsv);
  window.addEventListener("resize", debounce(renderCharts, 120));
}

function showTab(tab) {
  document.querySelectorAll(".tab-page").forEach((page) => page.classList.remove("active"));
  document.querySelector(`#tab-${tab}`).classList.add("active");
  document.querySelectorAll(".bottom-nav button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tab);
  });
  if (tab === "channel") renderChannelInsights();
  renderCharts();
}

function loadRecords() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    const current = Array.isArray(saved) ? saved.map(normalizeRecord) : [];
    return seedHistoricalData(current).sort(byDateAsc);
  } catch {
    return seedHistoricalData([]).sort(byDateAsc);
  }
}

function seedHistoricalData(current) {
  if (localStorage.getItem(SEED_KEY) === "yes") return current;
  if (!window.HISTORICAL_DATA_TSV) return current;
  const parsed = parseTable(window.HISTORICAL_DATA_TSV).records;
  const merged = [...current];
  parsed.forEach((record) => upsertInto(merged, record));
  localStorage.setItem(SEED_KEY, "yes");
  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged.sort(byDateAsc)));
  return merged;
}

function persist() {
  records.sort(byDateAsc);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  scheduleBackendSync();
}

async function syncFromBackend() {
  setSyncStatus("syncing", "Senkronize ediliyor...");
  try {
    const response = await fetch(`${API_BASE}/api/records`, { cache: "no-store" });
    if (!response.ok) throw new Error("API yok");
    const payload = await response.json();
    const serverRecords = Array.isArray(payload.records) ? payload.records.map(normalizeRecord) : [];
    const merged = mergeRecords(records, serverRecords);
    const localCount = records.length;
    records = merged.sort(byDateAsc);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    backendAvailable = true;
    selectedMonth = getAllMonths()[0] || selectedMonth;
    renderAll();
    setSyncStatus("online", `Senkronize: ${records.length} kayıt`);
    if (records.length !== serverRecords.length || localCount > serverRecords.length) {
      await pushRecordsToBackend();
    }
  } catch {
    backendAvailable = false;
    setSyncStatus("offline", "Yerel mod: backend kapalı");
  }
}

function mergeRecords(localRecords, serverRecords) {
  const map = new Map();
  localRecords.forEach((record) => map.set(record.date, normalizeRecord(record)));
  serverRecords.forEach((record) => map.set(record.date, normalizeRecord(record)));
  return [...map.values()];
}

function scheduleBackendSync() {
  if (!backendAvailable) {
    setSyncStatus("offline", "Yerel kayıt alındı");
  }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(pushRecordsToBackend, 450);
}

async function pushRecordsToBackend() {
  try {
    setSyncStatus("syncing", "Kaydediliyor...");
    const response = await fetch(`${API_BASE}/api/records`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ records }),
    });
    if (!response.ok) throw new Error("Kayit basarisiz");
    const payload = await response.json();
    backendAvailable = true;
    setSyncStatus("online", `Senkronize: ${payload.count || records.length} kayıt`);
  } catch {
    backendAvailable = false;
    setSyncStatus("offline", "Yerel mod: backend kapalı");
  }
}

function setSyncStatus(state, text) {
  if (!syncStatus) return;
  syncStatus.dataset.state = state;
  syncStatus.lastChild.textContent = ` ${text}`;
}

function saveFormRecord(event) {
  event.preventDefault();
  const data = new FormData(form);
  const record = normalizeRecord({
    date: data.get("date"),
    yemeksepeti: parseMoney(data.get("yemeksepeti")),
    trendyol: parseMoney(data.get("trendyol")),
    getir: parseMoney(data.get("getir")),
    card: parseMoney(data.get("card")),
    cash: parseMoney(data.get("cash")),
  });
  upsertInto(records, record);
  selectedMonth = record.date.slice(0, 7);
  persist();
  form.reset();
  dateInput.value = record.date;
  updateLiveTotal();
  renderAll();
  showTab("general");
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

function upsertInto(target, record) {
  const index = target.findIndex((item) => item.date === record.date);
  if (index >= 0) target[index] = record;
  else target.push(record);
}

function renderAll() {
  renderSummary();
  renderPerformanceScore();
  renderTargetPanel();
  renderSmartAlerts();
  renderHeatmap();
  renderCalendar();
  renderMonthly();
  renderMonthlyInsights();
  renderChannels();
  renderChannelInsights();
  renderTableControls();
  renderTable();
  renderEntryStats();
  renderCharts();
}

function renderSummary() {
  const today = toDateInput(new Date());
  const yesterday = addDays(today, -1);
  const todayTotal = totalForDate(today);
  const yesterdayTotal = totalForDate(yesterday);
  const weekTotal = totalForRange(addDays(today, -6), today);
  const previousWeekTotal = totalForRange(addDays(today, -13), addDays(today, -7));
  const thisMonth = toMonthInput(new Date());
  const monthTotal = totalForMonth(thisMonth);
  const previousMonth = addMonths(thisMonth, -1);
  const previousMonthTotal = totalForMonth(previousMonth);
  const allTotal = sum(records, "total");
  const average = records.length ? Math.round(allTotal / records.length) : 0;

  setText("#todayTotal", `${formatMoney(todayTotal)} ₺`);
  setText("#todayDate", formatDate(today));
  setText("#todayChange", changeText(todayTotal, yesterdayTotal));
  styleChange("#todayChange", todayTotal - yesterdayTotal);
  setText("#yesterdayTotal", `${formatMoney(yesterdayTotal)} ₺`);
  setText("#yesterdayHint", yesterdayTotal ? formatDate(yesterday) : "Veri yok");
  setText("#yesterdayChange", yesterdayTotal ? getDayName(yesterday) : "-");
  setText("#weekTotal", `${formatMoney(weekTotal)} ₺`);
  setText("#weekChange", changeText(weekTotal, previousWeekTotal));
  styleChange("#weekChange", weekTotal - previousWeekTotal);
  setText("#monthTotal", `${formatMoney(monthTotal)} ₺`);
  setText("#monthChange", changeText(monthTotal, previousMonthTotal));
  styleChange("#monthChange", monthTotal - previousMonthTotal);
  setText("#allTotal", `${formatMoney(allTotal)} ₺`);
  setText("#recordCount", `${records.length} gün`);
  setText("#dailyAverage", `${formatMoney(average)} ₺`);
  setText("#activeDayCount", `Gün sayısı: ${records.length}`);
}

function renderPerformanceScore() {
  const today = toDateInput(new Date());
  const yesterday = addDays(today, -1);
  const todayTotal = totalForDate(today);
  const yesterdayTotal = totalForDate(yesterday);
  const last7Avg = averageForRange(addDays(today, -7), addDays(today, -1));
  const thisMonth = toMonthInput(new Date());
  const monthProgress = Math.min(1.25, totalForMonth(thisMonth) / monthlyTarget);
  const todayScore = last7Avg ? clamp((todayTotal / last7Avg) * 40, 0, 45) : todayTotal ? 25 : 0;
  const changeScore = yesterdayTotal ? clamp(((todayTotal - yesterdayTotal) / yesterdayTotal) * 18 + 18, 0, 25) : todayTotal ? 16 : 0;
  const targetScore = clamp(monthProgress * 30, 0, 30);
  const score = Math.round(clamp(todayScore + changeScore + targetScore, 0, 100));
  const comment = performanceComment(score, todayTotal, last7Avg);

  setText("#performanceScore", String(score));
  setText("#performanceComment", comment);
  drawScoreGauge("scoreGauge", score);
}

function renderTargetPanel() {
  const today = toDateInput(new Date());
  const month = toMonthInput(new Date());
  const actual = totalForMonth(month);
  const remaining = Math.max(0, monthlyTarget - actual);
  const daysLeft = Math.max(0, getDaysInMonth(month) - Number(today.slice(8, 10)));
  const requiredAvg = daysLeft ? Math.ceil(remaining / daysLeft) : remaining;
  const percent = (actual / monthlyTarget) * 100;
  const color = targetColor(percent);

  setText("#targetAmount", `${formatCurrency(monthlyTarget)} ₺`);
  setText("#targetActual", `${formatCurrency(actual)} ₺`);
  setText("#targetRemaining", `${formatCurrency(remaining)} ₺`);
  setText("#targetDaysLeft", String(daysLeft));
  setText("#targetRequiredAvg", `${formatCurrency(requiredAvg)} ₺`);
  setText("#targetPercent", formatPercent(percent));
  document.querySelector("#targetPercent").style.background = color;
  const progress = document.querySelector("#targetProgress");
  progress.style.width = `${Math.min(100, percent)}%`;
  progress.style.background = color;
}

function renderSmartAlerts() {
  const today = toDateInput(new Date());
  const yesterday = addDays(today, -1);
  const todayTotal = totalForDate(today);
  const yesterdayTotal = totalForDate(yesterday);
  const last7Avg = averageForRange(addDays(today, -7), addDays(today, -1));
  const todayRecord = records.find((record) => record.date === today) || normalizeRecord({ date: today });
  const todayChannelsTotal = fields.reduce((total, field) => total + todayRecord[field], 0);
  const alerts = [];

  if (yesterdayTotal && todayTotal < yesterdayTotal * 0.8) {
    alerts.push({ type: "risk", icon: "!", title: "Düne göre düşüş var", text: `Bugün ciro dünden ${formatPercent(((yesterdayTotal - todayTotal) / yesterdayTotal) * 100)} düşük.` });
  }
  if (last7Avg && todayTotal > last7Avg) {
    alerts.push({ type: "positive", icon: "+", title: "Ortalamanın üzerinde", text: `Bugün son 7 günlük ortalamanın üzerinde ilerliyor.` });
  }
  fields.forEach((field) => {
    const share = todayChannelsTotal ? (todayRecord[field] / todayChannelsTotal) * 100 : 0;
    if (share > 50) {
      alerts.push({ type: "caution", icon: "%", title: "Kanal bağımlılığı arttı", text: `${channels[field].name} bugün cironun ${formatPercent(share)} payını oluşturuyor.` });
    }
  });
  const last3 = lastNDays(3).map((date) => totalForDate(date));
  if (last3.length === 3 && last3[0] > last3[1] && last3[1] > last3[2]) {
    alerts.push({ type: "risk", icon: "↓", title: "3 gündür düşüş trendi", text: "Son 3 günlük toplamlar ardışık olarak düşüyor." });
  }
  const required = requiredDailyForTarget();
  const monthAverage = averageForMonth(toMonthInput(new Date()));
  if (required > monthAverage && required > 0) {
    alerts.push({ type: "caution", icon: "=", title: "Hedef temposu yükseldi", text: `Hedef için kalan günlerde günlük ${formatCurrency(required)} ₺ gerekiyor.` });
  }
  if (!alerts.length) {
    alerts.push({ type: "info", icon: "i", title: "Takip dengede", text: "Bugün için kritik bir uyarı oluşmadı." });
  }

  document.querySelector("#smartAlerts").innerHTML = alerts.slice(0, 5).map(alertMarkup).join("");
}

function renderHeatmap() {
  const dates = lastNDays(30);
  const values = dates.map((date) => totalForDate(date));
  const max = Math.max(1, ...values);
  document.querySelector("#salesHeatmap").innerHTML = dates.map((date, index) => {
    const value = values[index];
    const opacity = value ? 0.16 + (value / max) * 0.84 : 0.05;
    const title = `${formatDate(date)} - ${getDayName(date)} - ${formatCurrency(value)} ₺`;
    return `<div class="heat-cell" title="${title}" style="background: rgba(200,16,46,${opacity.toFixed(2)})"><span>${date.slice(8, 10)}</span></div>`;
  }).join("");
}

function renderCalendar() {
  const month = selectedMonth || toMonthInput(new Date());
  const data = getMonthData(month);
  const byDate = new Map(data.map((record) => [record.date, record]));
  const first = new Date(`${month}-01T12:00:00`);
  const startOffset = first.getDay() === 0 ? 6 : first.getDay() - 1;
  const days = getDaysInMonth(month);
  const bestDates = new Set([...data].sort((a, b) => b.total - a.total).slice(0, 3).map((record) => record.date));
  const max = Math.max(1, ...data.map((record) => record.total));
  const heads = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((day) => `<div class="calendar-head">${day}</div>`);
  const blanks = Array.from({ length: startOffset }, () => `<div class="calendar-day is-empty"></div>`);
  const cells = Array.from({ length: days }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    const date = `${month}-${day}`;
    const record = byDate.get(date);
    const value = record?.total || 0;
    const color = heatColor(value, max);
    return `<div class="calendar-day ${record ? "" : "is-empty"} ${bestDates.has(date) ? "is-top" : ""}" title="${formatDate(date)} - ${formatCurrency(value)} ₺">
      <small>${index + 1}</small>
      <strong>${value ? `${formatCurrency(value)} ₺` : "-"}</strong>
      <span class="day-dot" style="background:${color}"></span>
    </div>`;
  });
  document.querySelector("#calendarView").innerHTML = [...heads, ...blanks, ...cells].join("");
}

function renderMonthly() {
  const months = getAllMonths();
  if (!months.includes(selectedMonth)) selectedMonth = months[0] || selectedMonth;
  document.querySelector("#monthlyPills").innerHTML = months.map((month) => (
    `<button class="${month === selectedMonth ? "active" : ""}" type="button" data-month="${month}">${monthLabel(month)}</button>`
  )).join("");
  document.querySelectorAll("#monthlyPills button").forEach((button) => {
    button.addEventListener("click", () => {
      selectedMonth = button.dataset.month;
      renderMonthly();
      renderChannels();
      renderTableControls();
      renderTable();
      renderCharts();
    });
  });

  document.querySelector("#monthlyCards").innerHTML = months.slice(0, 12).map((month) => {
    const data = getMonthData(month);
    const total = sum(data, "total");
    const avg = data.length ? Math.round(total / data.length) : 0;
    const max = data.length ? Math.max(...data.map((item) => item.total)) : 0;
    const previous = totalForMonth(addMonths(month, -1));
    const diff = total - previous;
    return `<article class="month-card">
      <h3>${monthLabel(month)}</h3>
      <strong>${formatMoney(total)} ₺</strong>
      <p>${data.length} aktif gün<br>Ort: ${formatMoney(avg)} ₺<br>Max: ${formatMoney(max)} ₺</p>
      <p class="${diff >= 0 ? "positive" : "negative"}">${changeText(total, previous)}</p>
    </article>`;
  }).join("");
}

function renderMonthlyInsights() {
  const months = getAllMonths();
  const monthStats = months.map((month) => {
    const data = getMonthData(month);
    const total = sum(data, "total");
    return { month, total, avg: data.length ? Math.round(total / data.length) : 0 };
  });
  const best = [...monthStats].sort((a, b) => b.total - a.total)[0];
  const weakest = [...monthStats].sort((a, b) => a.total - b.total)[0];
  const current = monthStats.find((item) => item.month === selectedMonth) || monthStats[0];
  document.querySelector("#monthlyInsights").innerHTML = [
    { label: "En iyi ay", title: best ? monthLabel(best.month) : "-", value: best ? `${formatCurrency(best.total)} ₺` : "0 ₺" },
    { label: "En zayıf ay", title: weakest ? monthLabel(weakest.month) : "-", value: weakest ? `${formatCurrency(weakest.total)} ₺` : "0 ₺" },
    { label: "Seçili ay günlük ort.", title: current ? monthLabel(current.month) : "-", value: current ? `${formatCurrency(current.avg)} ₺` : "0 ₺" },
  ].map((item) => `<article class="insight-card"><small>${item.label}</small><strong>${item.value}</strong><p>${item.title}</p></article>`).join("");
}

function renderChannels() {
  const total = sum(records, "total");
  document.querySelector("#channelCards").innerHTML = fields.map((field) => {
    const amount = sum(records, field);
    const percent = total ? (amount / total) * 100 : 0;
    const active = records.filter((record) => record[field] > 0);
    const avg = active.length ? Math.round(amount / active.length) : 0;
    const max = active.length ? Math.max(...active.map((record) => record[field])) : 0;
    return `<article class="channel-card" style="border-left-color:${channels[field].color}">
      <h3>${channels[field].name}</h3>
      <strong style="color:${channels[field].color}">${formatMoney(amount)} ₺</strong>
      <p>${percent.toFixed(1)}% pay<br>Ort: ${formatMoney(avg)} ₺<br>Max: ${formatMoney(max)} ₺</p>
      <div class="progress"><i style="width:${Math.min(100, percent)}%;background:${channels[field].color}"></i></div>
    </article>`;
  }).join("");

  const ranked = fields.map((field) => ({ field, amount: sum(records, field) })).sort((a, b) => b.amount - a.amount);
  const max = ranked[0]?.amount || 1;
  document.querySelector("#channelRanking").innerHTML = ranked.map((item, index) => `
    <div class="ranking-item">
      <div class="ranking-badge">${index + 1}</div>
      <div>
        <div class="ranking-title" style="color:${channels[item.field].color}">${channels[item.field].name}</div>
        <div class="ranking-subtitle">${((item.amount / total) * 100 || 0).toFixed(1)}% pay</div>
      </div>
      <div class="ranking-bar"><div class="ranking-fill" style="width:${(item.amount / max) * 100}%;background:${channels[item.field].color}"></div></div>
      <div class="ranking-value">${formatMoney(item.amount)} ₺</div>
    </div>
  `).join("");
}

function renderChannelInsights() {
  const total = sum(records, "total");
  const ranked = fields.map((field) => ({ field, amount: sum(records, field) })).sort((a, b) => b.amount - a.amount);
  const strongest = ranked[0];
  if (!strongest) return;

  const share = total ? (strongest.amount / total) * 100 : 0;
  const trend = channelTrend(strongest.field);
  setText("#strongChannelName", channels[strongest.field].name);
  setText("#strongChannelDetail", `${formatPercent(share)} pay, son 30 gün değişim ${trend >= 0 ? "+" : "-"}${formatPercent(Math.abs(trend))}`);
  document.querySelector("#strongChannelCard").style.borderLeftColor = channels[strongest.field].color;
  drawSparkline("strongChannelSpark", lastNDays(30).map((date) => recordForDate(date)?.[strongest.field] || 0), channels[strongest.field].color);

  const dependencyAlerts = ranked.slice(0, 3).map((item, index) => {
    const itemShare = total ? (item.amount / total) * 100 : 0;
    const type = itemShare > 50 ? "caution" : index === 0 ? "info" : "positive";
    return {
      type,
      icon: index + 1,
      title: channels[item.field].name,
      text: `${formatCurrency(item.amount)} ₺ toplam ciro, ${formatPercent(itemShare)} pay. Son 30 gün değişim ${channelTrend(item.field) >= 0 ? "+" : "-"}${formatPercent(Math.abs(channelTrend(item.field)))}.`,
    };
  });
  document.querySelector("#dependencyAnalysis").innerHTML = dependencyAlerts.map(alertMarkup).join("");
}

function renderTableControls() {
  const months = getAllMonths();
  tableMonth.innerHTML = months.map((month) => `<option value="${month}">${monthLabel(month)}</option>`).join("");
  tableMonth.value = selectedMonth;
}

function renderTable() {
  const data = getMonthData(selectedMonth).sort(byDateDesc);
  const total = sum(data, "total");
  const avg = data.length ? Math.round(total / data.length) : 0;
  const body = document.querySelector("#tableBody");
  body.innerHTML = data.map((record) => `
    <tr>
      <td>${formatDate(record.date)}</td>
      <td>${formatMoney(record.yemeksepeti)}</td>
      <td>${formatMoney(record.trendyol)}</td>
      <td>${formatMoney(record.getir)}</td>
      <td>${formatMoney(record.card)}</td>
      <td>${formatMoney(record.cash)}</td>
      <td><strong>${formatMoney(record.total)}</strong></td>
      <td><button class="delete-btn" type="button" data-delete="${record.date}">×</button></td>
    </tr>
  `).join("");

  if (data.length) {
    body.insertAdjacentHTML("beforeend", `<tr class="row-summary">
      <td>TOPLAM</td>
      <td>${formatMoney(sum(data, "yemeksepeti"))}</td>
      <td>${formatMoney(sum(data, "trendyol"))}</td>
      <td>${formatMoney(sum(data, "getir"))}</td>
      <td>${formatMoney(sum(data, "card"))}</td>
      <td>${formatMoney(sum(data, "cash"))}</td>
      <td>${formatMoney(total)}</td>
      <td></td>
    </tr><tr class="row-summary"><td>ORTALAMA</td><td colspan="7">${formatMoney(avg)} ₺</td></tr>`);
  } else {
    body.innerHTML = `<tr><td colspan="8">Bu ay için kayıt yok.</td></tr>`;
  }

  body.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", () => {
      records = records.filter((record) => record.date !== button.dataset.delete);
      persist();
      renderAll();
    });
  });
}

function renderEntryStats() {
  const last = [...records].sort(byDateDesc)[0];
  const daysInMonth = getDaysInMonth(toMonthInput(new Date()));
  const monthData = getMonthData(toMonthInput(new Date()));
  const percent = Math.min(100, Math.round((monthData.length / daysInMonth) * 100));
  setText("#lastEntryDate", last ? formatDate(last.date) : "-");
  setText("#lastEntryDay", last ? getDayName(last.date) : "-");
  setText("#monthEntryCount", `${monthData.length} / ${daysInMonth}`);
  setText("#monthEntryPercent", `${percent}% tamamlandı`);
  document.querySelector("#monthEntryProgress").style.width = `${percent}%`;
}

function renderCharts() {
  drawScoreGauge("scoreGauge", Number(document.querySelector("#performanceScore").textContent) || 0);
  drawTodayDonut();
  drawTodayVsAverage();
  drawSparklines();
  drawTrendChart();
  drawWeeklyChart();
  drawBestWorst();
  drawDowChart();
  drawMonthlyLine();
  drawMonthlyStack();
  drawMonthlyTargetChart();
  drawChannelTrend();
}

function drawTrendChart() {
  const today = toDateInput(new Date());
  const points = Array.from({ length: 30 }, (_, index) => {
    const date = addDays(today, index - 29);
    return { label: formatDate(date).slice(0, 5), value: totalForDate(date) };
  });
  const avg = movingAverage(points.map((point) => point.value), 7);
  drawLineChart("trendChart", points.map((p) => p.label), [
    { name: "Günlük Toplam", values: points.map((p) => p.value), color: "#c8102e", fill: true },
    { name: "7 Günlük Ortalama", values: avg, color: "#666", fill: false },
  ]);
}

function drawWeeklyChart() {
  const today = toDateInput(new Date());
  const labels = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
  const day = new Date(`${today}T12:00:00`).getDay() || 7;
  const monday = addDays(today, 1 - day);
  const thisWeek = labels.map((_, index) => totalForDate(addDays(monday, index)));
  const lastWeek = labels.map((_, index) => totalForDate(addDays(monday, index - 7)));
  drawGroupedBarChart("weeklyChart", labels, [
    { name: "Bu Hafta", values: thisWeek, color: "#c8102e" },
    { name: "Geçen Hafta", values: lastWeek, color: "#adb5bd" },
  ]);
}

function drawBestWorst() {
  const sorted = [...records].sort((a, b) => b.total - a.total);
  document.querySelector("#bestDays").innerHTML = sorted.slice(0, 5).map((record, index) => rankingRow(record, index, ["🥇", "🥈", "🥉"][index] || `${index + 1}.`)).join("");
  document.querySelector("#worstDays").innerHTML = sorted.slice(-5).reverse().map((record, index) => rankingRow(record, index, `${index + 1}`)).join("");
}

function rankingRow(record, index, badge) {
  return `<div class="ranking-item">
    <div class="ranking-badge">${badge}</div>
    <div>
      <div class="ranking-title">${formatDate(record.date)}</div>
      <div class="ranking-subtitle">${getDayName(record.date)}</div>
    </div>
    <div class="ranking-value">${formatMoney(record.total)} ₺</div>
  </div>`;
}

function drawDowChart() {
  const totals = Array(7).fill(0);
  const counts = Array(7).fill(0);
  records.forEach((record) => {
    const day = new Date(`${record.date}T12:00:00`).getDay();
    totals[day] += record.total;
    counts[day] += 1;
  });
  const values = totals.map((total, index) => counts[index] ? Math.round(total / counts[index]) : 0);
  drawHorizontalBarChart("dowChart", ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"], values, "#c8102e");
}

function drawMonthlyLine() {
  const months = getAllMonths().slice(0, 12).reverse();
  drawLineChart("monthlyLineChart", months.map((m) => monthLabel(m).split(" ")[0]), [
    { name: "Aylık Gelir", values: months.map(totalForMonth), color: "#c8102e", fill: true },
  ]);
}

function drawMonthlyStack() {
  const months = getAllMonths().slice(0, 12).reverse();
  drawStackedBarChart("monthlyStackChart", months.map((m) => monthLabel(m).split(" ")[0]), fields.map((field) => ({
    name: channels[field].name,
    color: channels[field].color,
    values: months.map((month) => sum(getMonthData(month), field)),
  })));
}

function drawChannelTrend() {
  const today = toDateInput(new Date());
  const labels = Array.from({ length: 30 }, (_, index) => formatDate(addDays(today, index - 29)).slice(0, 5));
  drawLineChart("channelTrendChart", labels, fields.map((field) => ({
    name: channels[field].name,
    color: channels[field].color,
    values: Array.from({ length: 30 }, (_, index) => {
      const record = records.find((item) => item.date === addDays(today, index - 29));
      return record ? record[field] : 0;
    }),
  })));
}

function drawTodayDonut() {
  const today = toDateInput(new Date());
  const record = recordForDate(today) || normalizeRecord({ date: today });
  const items = fields.map((field) => ({
    label: channels[field].name,
    value: record[field],
    color: channels[field].color,
  }));
  const total = items.reduce((value, item) => value + item.value, 0);
  document.querySelector("#todayDonutLegend").innerHTML = items.map((item) => {
    const percent = total ? (item.value / total) * 100 : 0;
    return `<div class="legend-item">
      <span class="legend-swatch" style="background:${item.color}"></span>
      <span><span class="legend-label">${item.label}</span><br><span class="legend-meta">${formatCurrency(item.value)} ₺</span></span>
      <strong>${formatPercent(percent)}</strong>
    </div>`;
  }).join("");
  drawDonutChart("todayDonutChart", items);
}

function drawTodayVsAverage() {
  const today = toDateInput(new Date());
  const todayTotal = totalForDate(today);
  const last7 = averageForRange(addDays(today, -7), addDays(today, -1));
  const monthAvg = averageForMonth(toMonthInput(new Date()));
  drawSingleBarChart("todayVsAverageChart", ["Bugün", "Son 7 Gün", "Bu Ay Ort."], [todayTotal, last7, monthAvg], ["#c8102e", "#f08c00", "#0ca678"]);
}

function drawSparklines() {
  const values = lastNDays(7).map((date) => totalForDate(date));
  drawSparkline("sparkToday", values, "#c8102e");
  drawSparkline("sparkWeek", values, "#228be6");
  drawSparkline("sparkMonth", values, "#7950f2");
  drawSparkline("sparkAverage", movingAverage(values, 3), "#0ca678");
}

function drawMonthlyTargetChart() {
  const months = getAllMonths().slice(0, 12).reverse();
  drawSingleBarChart("monthlyTargetChart", months.map((m) => monthLabel(m).split(" ")[0]), months.map(totalForMonth), months.map((month) => targetColor((totalForMonth(month) / monthlyTarget) * 100)), monthlyTarget);
}

function drawScoreGauge(id, score) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.min(width, height) / 2 - 14;
  const start = -Math.PI * 0.78;
  const end = Math.PI * 0.78;
  const progress = start + ((end - start) * score) / 100;

  ctx.lineCap = "round";
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#eceff3";
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, start, end);
  ctx.stroke();
  ctx.strokeStyle = scoreColor(score);
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, start, progress);
  ctx.stroke();
  ctx.fillStyle = "#252a32";
  ctx.font = "800 28px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(String(score), centerX, centerY + 8);
  ctx.fillStyle = "#717782";
  ctx.font = "12px system-ui";
  ctx.fillText("/ 100", centerX, centerY + 29);
}

function drawDonutChart(id, items) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const total = items.reduce((value, item) => value + item.value, 0);
  const radius = Math.min(width, height) * 0.32;
  const cx = width / 2;
  const cy = height / 2;
  let start = -Math.PI / 2;

  if (!total) {
    ctx.fillStyle = "#717782";
    ctx.font = "14px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Bugün veri yok", cx, cy);
    return;
  }

  items.forEach((item) => {
    const angle = (item.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, start + angle);
    ctx.closePath();
    ctx.fillStyle = item.color;
    ctx.fill();
    start += angle;
  });
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.6, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.fillStyle = "#252a32";
  ctx.font = "800 18px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(`${formatCurrency(total)} ₺`, cx, cy + 6);
}

function drawSingleBarChart(id, labels, values, colors, targetLine = null) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const pad = { top: 28, right: 20, bottom: 44, left: 62 };
  const max = Math.max(1, targetLine || 0, ...values);
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  drawGrid(ctx, width, height, pad, max);
  labels.forEach((label, index) => {
    const barW = Math.max(18, chartW / labels.length - 18);
    const x = pad.left + index * (chartW / labels.length) + 9;
    const h = (values[index] / max) * chartH;
    ctx.fillStyle = Array.isArray(colors) ? colors[index] : colors;
    roundedRect(ctx, x, pad.top + chartH - h, barW, h, 5);
    ctx.fill();
  });
  if (targetLine) {
    const y = pad.top + chartH - (targetLine / max) * chartH;
    ctx.strokeStyle = "#d8a31a";
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawXAxis(ctx, labels, width, height, pad);
}

function drawSparkline(id, values, color) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const max = Math.max(1, ...values);
  const min = Math.min(...values, 0);
  const range = Math.max(1, max - min);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = values.length === 1 ? 0 : (index / (values.length - 1)) * width;
    const y = height - 5 - ((value - min) / range) * (height - 10);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function drawLineChart(id, labels, datasets) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const pad = { top: 26, right: 20, bottom: 42, left: 62 };
  const max = Math.max(1, ...datasets.flatMap((set) => set.values));
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  drawGrid(ctx, width, height, pad, max);

  datasets.forEach((set) => {
    ctx.beginPath();
    set.values.forEach((value, index) => {
      const x = pad.left + (labels.length === 1 ? 0 : (index / (labels.length - 1)) * chartW);
      const y = pad.top + chartH - (value / max) * chartH;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = set.color;
    ctx.lineWidth = 3;
    ctx.stroke();
  });
  drawXAxis(ctx, labels, width, height, pad);
  drawLegend(ctx, datasets, width, pad.top);
}

function drawGroupedBarChart(id, labels, datasets) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const pad = { top: 26, right: 20, bottom: 42, left: 62 };
  const max = Math.max(1, ...datasets.flatMap((set) => set.values));
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  drawGrid(ctx, width, height, pad, max);
  labels.forEach((_, index) => {
    const groupW = chartW / labels.length;
    datasets.forEach((set, setIndex) => {
      const barW = groupW / datasets.length - 8;
      const x = pad.left + index * groupW + setIndex * (barW + 8) + 7;
      const h = (set.values[index] / max) * chartH;
      ctx.fillStyle = set.color;
      roundedRect(ctx, x, pad.top + chartH - h, barW, h, 4);
      ctx.fill();
    });
  });
  drawXAxis(ctx, labels, width, height, pad);
  drawLegend(ctx, datasets, width, pad.top);
}

function drawHorizontalBarChart(id, labels, values, color) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const pad = { top: 20, right: 26, bottom: 20, left: 70 };
  const max = Math.max(1, ...values);
  const rowH = (height - pad.top - pad.bottom) / labels.length;
  ctx.clearRect(0, 0, width, height);
  labels.forEach((label, index) => {
    const barW = ((width - pad.left - pad.right) * values[index]) / max;
    const y = pad.top + index * rowH + 8;
    ctx.fillStyle = "#717782";
    ctx.font = "12px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(label, pad.left - 12, y + 14);
    ctx.fillStyle = color;
    roundedRect(ctx, pad.left, y, barW, Math.max(8, rowH - 16), 4);
    ctx.fill();
    ctx.fillStyle = "#252a32";
    ctx.textAlign = "left";
    ctx.fillText(formatMoney(values[index]), pad.left + barW + 8, y + 14);
  });
}

function drawStackedBarChart(id, labels, datasets) {
  const canvas = document.getElementById(id);
  if (!canvas || !canvas.offsetParent) return;
  const ctx = setupCanvas(canvas);
  const { width, height } = canvas.getBoundingClientRect();
  const pad = { top: 28, right: 20, bottom: 54, left: 62 };
  const totals = labels.map((_, index) => datasets.reduce((total, set) => total + set.values[index], 0));
  const max = Math.max(1, ...totals);
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  drawGrid(ctx, width, height, pad, max);
  labels.forEach((_, index) => {
    const barW = chartW / labels.length - 12;
    const x = pad.left + index * (chartW / labels.length) + 6;
    let y = pad.top + chartH;
    datasets.forEach((set) => {
      const h = (set.values[index] / max) * chartH;
      y -= h;
      ctx.fillStyle = set.color;
      ctx.fillRect(x, y, barW, h);
    });
  });
  drawXAxis(ctx, labels, width, height, pad);
  drawLegend(ctx, datasets, width, pad.top);
}

function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * scale));
  canvas.height = Math.max(1, Math.floor(rect.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return ctx;
}

function drawGrid(ctx, width, height, pad, max) {
  const chartH = height - pad.top - pad.bottom;
  ctx.strokeStyle = "#e7e9ee";
  ctx.lineWidth = 1;
  ctx.font = "12px system-ui";
  ctx.fillStyle = "#717782";
  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (chartH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(formatMoney(Math.round(max - (max / 4) * i)), pad.left - 8, y + 4);
  }
}

function drawXAxis(ctx, labels, width, height, pad) {
  const step = Math.max(1, Math.ceil(labels.length / 8));
  const chartW = width - pad.left - pad.right;
  ctx.fillStyle = "#717782";
  ctx.font = "11px system-ui";
  ctx.textAlign = "center";
  labels.forEach((label, index) => {
    if (index % step !== 0 && index !== labels.length - 1) return;
    const x = pad.left + (labels.length === 1 ? 0 : (index / (labels.length - 1)) * chartW);
    ctx.fillText(label, x, height - 16);
  });
}

function drawLegend(ctx, datasets, width, y) {
  let x = width / 2 - Math.min(240, datasets.length * 48);
  ctx.font = "12px system-ui";
  datasets.forEach((set) => {
    ctx.fillStyle = set.color;
    ctx.fillRect(x, y - 14, 18, 8);
    ctx.fillStyle = "#555";
    ctx.textAlign = "left";
    ctx.fillText(set.name, x + 24, y - 6);
    x += Math.min(150, set.name.length * 8 + 48);
  });
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, Math.abs(height) / 2, Math.abs(width) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function updateLiveTotal() {
  const data = new FormData(form);
  const total = fields.reduce((value, field) => value + parseMoney(data.get(field)), 0);
  liveTotal.textContent = `Toplam: ${formatMoney(total)} ₺`;
}

function exportCsv() {
  const header = ["Tarih", "Yemeksepeti", "Trendyol", "Getir", "Kredi Kartı", "Nakit", "Toplam"];
  const rows = records.map((record) => [
    record.date,
    record.yemeksepeti,
    record.trendyol,
    record.getir,
    record.card,
    record.cash,
    record.total,
  ]);
  downloadFile("beylerbeyi-ciro.csv", [header, ...rows].map((row) => row.join(";")).join("\n"), "text/csv");
}

function parseTable(text) {
  const parsed = [];
  let skipped = 0;
  text.split(/\n+/).forEach((row) => {
    const cols = row.includes("\t") ? row.split("\t").map((cell) => cell.trim()) : row.split(/\s{2,}/).map((cell) => cell.trim());
    if (!/^\d{2}\.\d{2}\.\d{4}$/.test(cols[0] || "")) {
      skipped += 1;
      return;
    }
    if (cols.some((cell) => /BAYRAM|TATIL|KAPALI/i.test(cell))) {
      skipped += 1;
      return;
    }
    const record = normalizeRecord({
      date: parseTurkishDate(cols[0]),
      yemeksepeti: parseMoney(cols[1]),
      trendyol: parseMoney(cols[2]),
      getir: parseMoney(cols[3]),
      card: parseMoney(cols[4]),
      cash: parseMoney(cols[5]),
    });
    if (record.total > 0) parsed.push(record);
    else skipped += 1;
  });
  return { records: parsed, skipped };
}

function getAllMonths() {
  return [...new Set(records.map((record) => record.date.slice(0, 7)))].sort().reverse();
}

function getMonthData(month = selectedMonth) {
  return records.filter((record) => record.date.startsWith(month));
}

function totalForDate(date) {
  return records.find((record) => record.date === date)?.total || 0;
}

function totalForMonth(month) {
  return sum(getMonthData(month), "total");
}

function totalForRange(start, end) {
  return records.filter((record) => record.date >= start && record.date <= end).reduce((total, record) => total + record.total, 0);
}

function averageForRange(start, end) {
  const data = records.filter((record) => record.date >= start && record.date <= end);
  return data.length ? Math.round(sum(data, "total") / data.length) : 0;
}

function averageForMonth(month) {
  const data = getMonthData(month);
  return data.length ? Math.round(sum(data, "total") / data.length) : 0;
}

function lastNDays(count) {
  const today = toDateInput(new Date());
  return Array.from({ length: count }, (_, index) => addDays(today, index - count + 1));
}

function recordForDate(date) {
  return records.find((record) => record.date === date);
}

function requiredDailyForTarget() {
  const today = toDateInput(new Date());
  const month = toMonthInput(new Date());
  const remaining = Math.max(0, monthlyTarget - totalForMonth(month));
  const daysLeft = Math.max(0, getDaysInMonth(month) - Number(today.slice(8, 10)));
  return daysLeft ? Math.ceil(remaining / daysLeft) : remaining;
}

function channelTrend(field) {
  const today = toDateInput(new Date());
  const current = records.filter((record) => record.date >= addDays(today, -29) && record.date <= today);
  const previous = records.filter((record) => record.date >= addDays(today, -59) && record.date <= addDays(today, -30));
  const currentTotal = sum(current, field);
  const previousTotal = sum(previous, field);
  if (!previousTotal) return currentTotal ? 100 : 0;
  return ((currentTotal - previousTotal) / previousTotal) * 100;
}

function movingAverage(values, size) {
  return values.map((_, index) => {
    const slice = values.slice(Math.max(0, index - size + 1), index + 1);
    return Math.round(slice.reduce((total, value) => total + value, 0) / slice.length);
  });
}

function addDays(dateString, amount) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return toDateInput(date);
}

function addMonths(monthString, amount) {
  const date = new Date(`${monthString}-01T12:00:00`);
  date.setMonth(date.getMonth() + amount);
  return toMonthInput(date);
}

function getDaysInMonth(monthString) {
  const [year, month] = monthString.split("-").map(Number);
  return new Date(year, month, 0).getDate();
}

function byDateAsc(a, b) {
  return a.date.localeCompare(b.date);
}

function byDateDesc(a, b) {
  return b.date.localeCompare(a.date);
}

function sum(data, field) {
  return data.reduce((total, record) => total + Number(record[field] || 0), 0);
}

function alertMarkup(alert) {
  return `<div class="alert-item alert-${alert.type}">
    <div class="alert-icon">${alert.icon}</div>
    <div><strong>${alert.title}</strong><p>${alert.text}</p></div>
  </div>`;
}

function performanceComment(score, todayTotal, last7Avg) {
  if (!todayTotal) return "Bugün için veri yok. İlk satışlar girildiğinde skor oluşacak.";
  if (score >= 71) return "Bugün güçlü performans var.";
  if (score >= 41 && todayTotal >= last7Avg) return "Bugün ortalamanın üzerinde ilerliyorsunuz.";
  if (score >= 41) return "Bugün orta seviyede, gün sonu satışları belirleyici olacak.";
  return "Bugün satış temposu düşük, akşam saatleri kritik.";
}

function scoreColor(score) {
  if (score <= 40) return "#c8102e";
  if (score <= 70) return "#f08c00";
  return "#0ca678";
}

function targetColor(percent) {
  if (percent > 100) return "#d8a31a";
  if (percent >= 81) return "#0ca678";
  if (percent >= 51) return "#f08c00";
  return "#c8102e";
}

function heatColor(value, max) {
  if (!value) return "#e9edf2";
  const alpha = 0.18 + (value / max) * 0.82;
  return `rgba(200,16,46,${alpha.toFixed(2)})`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setText(selector, text) {
  document.querySelector(selector).textContent = text;
}

function styleChange(selector, diff) {
  document.querySelector(selector).className = diff >= 0 ? "positive" : "negative";
}

function changeText(current, previous) {
  if (!previous) return "▲ 0%";
  const change = ((current - previous) / previous) * 100;
  return `${change >= 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(0)}%`;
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

function formatDate(value) {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

function monthLabel(month) {
  const [year, monthNumber] = month.split("-");
  return `${monthNames[Number(monthNumber) - 1]} ${year}`;
}

function getDayName(dateString) {
  return dayNames[new Date(`${dateString}T12:00:00`).getDay()];
}

function toDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toMonthInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatMoney(value) {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value || 0);
}

function formatCurrency(value) {
  return formatMoney(value);
}

function formatPercent(value) {
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value || 0)}%`;
}

function downloadFile(name, content, type) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function debounce(fn, delay) {
  let timer = 0;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, delay);
  };
}
