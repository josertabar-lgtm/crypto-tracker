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

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function topCardHtml(c) {
  const change = c.price_change_percentage_24h;
  const up = change >= 0;
  const classes = ["top-card"];
  if (c.id === selectedCoin.id) classes.push("selected");
  if (c.id === XRP_ID) classes.push("is-xrp");
  return `
    <div class="${classes.join(" ")}" data-id="${c.id}">
      <div class="top-card-rank">#${c.market_cap_rank}</div>
      <img src="${c.image}" alt="${c.symbol}">
      <div class="top-card-name">${c.name}<span class="top-card-symbol">${c.symbol}</span></div>
      <div class="top-card-price">${fmtUsd(c.current_price)}</div>
      <div class="top-card-change ${up ? "up" : "down"}">${fmtPct(change)}</div>
    </div>`;
}

function renderTopCards(list) {
  const top3 = list.slice(0, 3);
  const xrp = list.find((c) => c.id === XRP_ID);
  const xrpInTop3 = top3.some((c) => c.id === XRP_ID);
  const cards = xrpInTop3 || !xrp ? top3 : [...top3, xrp];
  const container = document.getElementById("top-cards");
  container.innerHTML = cards.map(topCardHtml).join("");
  container.querySelectorAll(".top-card").forEach((el) => {
    el.addEventListener("click", () => {
      const c = list.find((x) => x.id === el.dataset.id);
      if (c) selectCoin(c);
    });
  });
}

function parseGoogleNewsItem(item) {
  const idx = item.title.lastIndexOf(" - ");
  if (idx > -1) {
    return { title: item.title.slice(0, idx), source: item.title.slice(idx + 3), link: item.link, pubDate: item.pubDate };
  }
  return { title: item.title, source: "", link: item.link, pubDate: item.pubDate };
}

async function fetchNews(coinName) {
  const searchUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(coinName + " cryptocurrency")}&hl=en-US&gl=US&ceid=US:en`;
  const url = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(searchUrl)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`News request failed: ${res.status}`);
  const data = await res.json();
  if (data.status !== "ok") throw new Error("News feed error");
  return (data.items || []).slice(0, 5).map(parseGoogleNewsItem);
}

function formatNewsDate(pubDate) {
  if (!pubDate) return "";
  const d = new Date(pubDate.replace(" ", "T") + "Z");
  if (isNaN(d)) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

async function loadNews(coinName) {
  const listEl = document.getElementById("news-list");
  document.getElementById("news-coin-name").textContent = `— ${coinName}`;
  listEl.innerHTML = `<li class="news-loading">Loading news for ${escapeHtml(coinName)}…</li>`;
  try {
    const items = await fetchNews(coinName);
    if (!items.length) {
      listEl.innerHTML = `<li class="news-empty">No recent news found for ${escapeHtml(coinName)}.</li>`;
      return;
    }
    listEl.innerHTML = items.map((n) => `
      <li class="news-item">
        <a href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>
        <div class="news-meta">${n.source ? escapeHtml(n.source) + " · " : ""}${formatNewsDate(n.pubDate)}</div>
      </li>
    `).join("");
  } catch (err) {
    console.error("Failed to load news:", err);
    listEl.innerHTML = `<li class="news-empty">Couldn't load news right now. Try again shortly.</li>`;
  }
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
  document.querySelectorAll("#top-cards .top-card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.id === c.id);
  });
  loadChart();
  loadNews(c.name);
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
    renderTopCards(coins);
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
  // Default chart + news focus on XRP after first load
  const xrp = coins.find((c) => c.id === XRP_ID);
  if (xrp) {
    document.getElementById("chart-coin-icon").src = xrp.image;
  }
  loadNews(selectedCoin.name);
});

refreshTimer = setInterval(() => refreshAll(false), REFRESH_MS);
