const API_BASE = "https://api.coingecko.com/api/v3";
const XRP_ID = "ripple";
const REFRESH_MS = 60000;

let coins = [];
let selectedCoin = { id: XRP_ID, symbol: "XRP", name: "XRP", image: "" };
let selectedDays = 7;
let chart = null;
let refreshTimer = null;

const fmtUsd = (n, opts = {}) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  const digits = n < 1 ? 4 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: opts.digits ?? digits,
    maximumFractionDigits: opts.digits ?? digits,
  }).format(n);
};

const fmtCompact = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);
};

const fmtPct = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
};

function setLastUpdated() {
  const el = document.getElementById("last-updated");
  el.textContent = `Updated ${new Date().toLocaleTimeString()}`;
}

function sparklineSvg(prices, up) {
  if (!prices || prices.length < 2) return "";
  const w = 110, h = 36, pad = 2;
  const min = Math.min(...prices), max = Math.max(...prices);
  const range = max - min || 1;
  const step = (w - pad * 2) / (prices.length - 1);
  const points = prices.map((p, i) => {
    const x = pad + i * step;
    const y = h - pad - ((p - min) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const color = up ? "#16c784" : "#ea3943";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}

async function fetchTopCoins() {
  const url = `${API_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=20&page=1&sparkline=true&price_change_percentage=24h`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Markets request failed: ${res.status}`);
  return res.json();
}

async function fetchChartData(coinId, days) {
  const url = `${API_BASE}/coins/${coinId}/market_chart?vs_currency=usd&days=${days}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Chart request failed: ${res.status}`);
  return res.json();
}

function renderXrpHero(xrp) {
  if (!xrp) return;
  document.getElementById("xrp-icon").src = xrp.image;
  document.getElementById("xrp-price").textContent = fmtUsd(xrp.current_price);
  const change = xrp.price_change_percentage_24h;
  const changeEl = document.getElementById("xrp-change");
  changeEl.textContent = `${fmtPct(change)} (24h)`;
  changeEl.className = "xrp-change " + (change >= 0 ? "up" : "down");
  document.getElementById("xrp-mcap").textContent = fmtCompact(xrp.market_cap);
  document.getElementById("xrp-vol").textContent = fmtCompact(xrp.total_volume);
  document.getElementById("xrp-rank").textContent = `#${xrp.market_cap_rank}`;
}

function renderTable(list) {
  const tbody = document.getElementById("coin-table-body");
  tbody.innerHTML = "";
  list.forEach((c) => {
    const tr = document.createElement("tr");
    tr.dataset.id = c.id;
    if (c.id === selectedCoin.id) tr.classList.add("selected");
    const change = c.price_change_percentage_24h;
    const up = change >= 0;
    tr.innerHTML = `
      <td>${c.market_cap_rank}</td>
      <td>
        <div class="coin-cell">
          <img src="${c.image}" alt="${c.symbol}">
          <span class="coin-name">${c.name}<span class="coin-symbol">${c.symbol}</span></span>
        </div>
      </td>
      <td>${fmtUsd(c.current_price)}</td>
      <td class="pct ${up ? "up" : "down"}">${fmtPct(change)}</td>
      <td>${fmtCompact(c.market_cap)}</td>
      <td class="sparkline-cell">${sparklineSvg(c.sparkline_in_7d?.price, up)}</td>
    `;
    tr.addEventListener("click", () => selectCoin(c));
    tbody.appendChild(tr);
  });
}

function selectCoin(c) {
  selectedCoin = { id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, image: c.image };
  document.getElementById("chart-coin-name").textContent = `${c.name} (${c.symbol.toUpperCase()})`;
  document.getElementById("chart-coin-icon").src = c.image;
  document.querySelectorAll("#coin-table-body tr").forEach((row) => {
    row.classList.toggle("selected", row.dataset.id === c.id);
  });
  loadChart();
}

function bucketLabel(days) {
  if (days <= 1) return "HH:mm";
  if (days <= 90) return "MMM d";
  return "MMM yyyy";
}

async function loadChart() {
  try {
    const data = await fetchChartData(selectedCoin.id, selectedDays);
    const points = data.prices.map(([t, p]) => ({ x: t, y: p }));
    const up = points.length > 1 && points[points.length - 1].y >= points[0].y;
    const color = up ? "#16c784" : "#ea3943";

    if (chart) {
      chart.data.datasets[0].data = points;
      chart.data.datasets[0].borderColor = color;
      chart.data.datasets[0].backgroundColor = up ? "rgba(22,199,132,0.08)" : "rgba(234,57,67,0.08)";
      chart.options.scales.x.time.unit = selectedDays <= 1 ? "hour" : selectedDays <= 90 ? "day" : "month";
      chart.update();
    } else {
      const ctx = document.getElementById("price-chart").getContext("2d");
      chart = new Chart(ctx, {
        type: "line",
        data: {
          datasets: [{
            data: points,
            borderColor: color,
            backgroundColor: up ? "rgba(22,199,132,0.08)" : "rgba(234,57,67,0.08)",
            fill: true,
            pointRadius: 0,
            borderWidth: 2,
            tension: 0.15,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => fmtUsd(ctx.parsed.y, { digits: ctx.parsed.y < 1 ? 5 : 2 }),
              },
            },
          },
          scales: {
            x: {
              type: "time",
              time: { unit: selectedDays <= 1 ? "hour" : selectedDays <= 90 ? "day" : "month" },
              grid: { color: "#1e2330" },
              ticks: { color: "#8b93a7" },
            },
            y: {
              grid: { color: "#1e2330" },
              ticks: { color: "#8b93a7", callback: (v) => fmtUsd(v) },
            },
          },
        },
      });
    }
  } catch (err) {
    console.error("Failed to load chart:", err);
  }
}

async function refreshAll(spin) {
  const btn = document.getElementById("refresh-btn");
  if (spin) btn.classList.add("spinning");
  try {
    coins = await fetchTopCoins();
    const xrp = coins.find((c) => c.id === XRP_ID);
    renderXrpHero(xrp);
    renderTable(coins);
    if (!chart) await loadChart();
    setLastUpdated();
  } catch (err) {
    console.error(err);
    document.getElementById("last-updated").textContent = "Failed to update (rate limited or offline) — retrying…";
  } finally {
    if (spin) setTimeout(() => btn.classList.remove("spinning"), 700);
  }
}

document.getElementById("timeframes").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  document.querySelectorAll("#timeframes button").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  selectedDays = Number(btn.dataset.days);
  loadChart();
});

document.getElementById("refresh-btn").addEventListener("click", () => refreshAll(true));

document.getElementById("chart-coin-icon").src = "";
refreshAll(false).then(() => {
  // Default chart focus on XRP after first load
  const xrp = coins.find((c) => c.id === XRP_ID);
  if (xrp) {
    document.getElementById("chart-coin-icon").src = xrp.image;
  }
});

refreshTimer = setInterval(() => refreshAll(false), REFRESH_MS);
