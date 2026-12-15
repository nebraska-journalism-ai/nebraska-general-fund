/* Nebraska General Fund receipts: actual vs forecast.
   Reads data/monthly_chart.csv (copied from nebraska-general-fund-receipts)
   and draws a line chart, a summary of the latest month and a table. */
(function () {
  "use strict";

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const state = { rows: [], range: "36", active: null };

  function parseCSV(text) {
    const out = [];
    let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") out.push(row);
        row = [];
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); out.push(row); }
    const head = out.shift();
    return out.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
  }

  function num(v) { return v === "" || v == null ? null : Number(v); }

  function clean(r) {
    const [y, m] = r.month.split("-").map(Number);
    return {
      month: r.month,
      year: y,
      m: m,
      label: `${MONTHS[m - 1]} ${y}`,
      short: `${SHORT[m - 1]} ${y}`,
      fiscalYear: r.fiscal_year,
      actual: num(r.actual_net_receipts),
      forecast: num(r.forecast_net_receipts),
      diff: num(r.difference),
      pct: num(r.percent_difference),
      source: r.forecast_source,
      rebaseline: r.first_reported_in_rebaseline === "true",
      firstRelease: r.first_release,
    };
  }

  // Money: $328.5 million, $1.05 billion
  function money(v, signed) {
    if (v == null) return "No forecast";
    const sign = v < 0 ? "−" : signed && v > 0 ? "+" : "";
    const a = Math.abs(v);
    let s;
    if (a >= 1e9) s = `$${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)} billion`;
    else if (a >= 1e6) s = `$${(a / 1e6).toFixed(1)} million`;
    else if (a >= 1e3) s = `$${Math.round(a / 1e3)} thousand`;
    else s = `$${a}`;
    return sign + s;
  }
  function pct(v) {
    if (v == null) return "";
    const sign = v < 0 ? "−" : v > 0 ? "+" : "";
    return `${sign}${Math.abs(v).toFixed(1)}%`;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // Months at which the state had just revised its forecast: the first release
  // of each month that was first reported in a re-baseline release.
  function revisionMonths(rows) {
    const set = new Set();
    rows.forEach((r) => { if (r.rebaseline && r.firstRelease) set.add(r.firstRelease); });
    return set;
  }

  // ---------- summary ----------
  function renderStats() {
    const rows = state.rows;
    const last = rows[rows.length - 1];
    const fy = rows.filter((r) => r.fiscalYear === last.fiscalYear && r.forecast != null);
    const fyA = fy.reduce((s, r) => s + r.actual, 0);
    const fyF = fy.reduce((s, r) => s + r.forecast, 0);
    const fyD = fyA - fyF;
    const fyLabel = last.fiscalYear.replace(/^(\d{4})-\d{2}(\d{2})$/, "$1-$2");
    const tiles = [
      [money(last.actual), `Receipts in ${last.label}`],
      [money(last.forecast), `Forecast for ${last.label}`],
      [`${money(last.diff, true)}`, `${pct(last.pct)} against the forecast`],
      [`${money(fyD, true)}`, `${pct(fyF ? (fyD / fyF) * 100 : null)} for fiscal year ${fyLabel} so far (${fy.length} month${fy.length === 1 ? "" : "s"})`],
    ];
    document.getElementById("stats").innerHTML = tiles
      .map(([n, l]) => `<div class="stat"><div class="num">${esc(n)}</div><div class="label">${esc(l)}</div></div>`)
      .join("");
    const notes = [];
    if (last.source === "pre_revision") notes.push(`The state revised its forecast just before reporting ${last.label}, and its own release shows the month at 0%. The forecast here is the one in force before that revision.`);
    if (fy.some((r) => r.source === "pre_revision") && last.source !== "pre_revision") notes.push("The fiscal year figure uses each month's forecast from before any revision.");
    document.getElementById("stats-note").textContent = notes.join(" ");
  }

  // ---------- chart ----------
  const chartEl = document.getElementById("chart");
  let svgEl, tipEl, geom;

  function visibleRows() {
    const r = state.rows;
    return state.range === "all" ? r : r.slice(-Number(state.range));
  }

  function niceMax(v) {
    const step = v > 1.2e9 ? 250e6 : 200e6;
    return { max: Math.ceil(v / step) * step, step };
  }

  function drawChart() {
    const rows = visibleRows();
    const revs = revisionMonths(state.rows);
    const W = Math.max(320, chartEl.clientWidth || 900);
    const narrow = W < 560;
    const H = narrow ? 300 : 380;
    const m = { top: 16, right: narrow ? 70 : 84, bottom: 34, left: narrow ? 44 : 52 };
    const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
    const maxVal = Math.max(...rows.map((r) => Math.max(r.actual || 0, r.forecast || 0)));
    const { max, step } = niceMax(maxVal);
    const x = (i) => m.left + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
    const y = (v) => m.top + ih - (v / max) * ih;

    // gridlines and y labels
    let grid = "", yAxis = "";
    for (let v = 0; v <= max + 1; v += step) {
      grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? "zero" : ""}"/>`;
      const lab = v === 0 ? "$0" : v >= 1e9 ? `$${(v / 1e9).toFixed(v % 1e9 ? 2 : 0)}B` : `$${v / 1e6}M`;
      yAxis += `<text x="${m.left - 8}" y="${y(v) + 4}" text-anchor="end">${lab}</text>`;
    }
    // x labels: each January (or each July in short ranges), thinned to fit
    let xAxis = "";
    const ticks = [];
    rows.forEach((r, i) => { if (r.m === 1) ticks.push(i); });
    const every = Math.max(1, Math.ceil(ticks.length / Math.floor(iw / 60)));
    ticks.forEach((i, k) => {
      if (k % every) return;
      xAxis += `<line x1="${x(i)}" x2="${x(i)}" y1="${m.top + ih}" y2="${m.top + ih + 5}" style="stroke:var(--muted)"/>`;
      xAxis += `<text x="${x(i)}" y="${m.top + ih + 20}" text-anchor="middle">${rows[i].year}</text>`;
    });

    // lines, broken where a value is missing
    function path(key) {
      let d = "", pen = false;
      rows.forEach((r, i) => {
        const v = r[key];
        if (v == null) { pen = false; return; }
        d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      return d;
    }
    // a lone forecast point between gaps gets a small mark so it isn't lost
    let lone = "";
    rows.forEach((r, i) => {
      if (r.forecast != null && (i === 0 || rows[i - 1].forecast == null) && (i === rows.length - 1 || rows[i + 1].forecast == null)) {
        lone += `<circle cx="${x(i)}" cy="${y(r.forecast)}" r="3" class="dot-forecast"/>`;
      }
    });
    let revMarks = "";
    rows.forEach((r, i) => {
      if (revs.has(r.month)) {
        const cx = x(i), by = m.top + ih - 2;
        revMarks += `<path d="M${cx} ${by - 9} L${cx + 5} ${by} L${cx - 5} ${by} Z" class="revision"><title>State revised its forecast before reporting ${esc(r.label)}</title></path>`;
      }
    });

    // end labels, nudged apart if they would collide
    const li = rows.length - 1;
    let ya = rows[li].actual != null ? y(rows[li].actual) : null;
    let lfIdx = li; while (lfIdx >= 0 && rows[lfIdx].forecast == null) lfIdx--;
    let yf = lfIdx === li ? y(rows[li].forecast) : null;
    if (ya != null && yf != null && Math.abs(ya - yf) < 16) {
      const mid = (ya + yf) / 2;
      if (ya <= yf) { ya = mid - 8; yf = mid + 8; } else { ya = mid + 8; yf = mid - 8; }
    }
    let ends = "";
    if (ya != null) ends += `<text class="endlabel" x="${x(li) + 8}" y="${ya + 4}">Actual</text>`;
    if (yf != null) ends += `<text class="endlabel" x="${x(li) + 8}" y="${yf + 4}" style="font-weight:400;fill:var(--muted)">Forecast</text>`;

    const first = rows[0], last = rows[li];
    chartEl.innerHTML = `
      <svg class="plot" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="img"
        aria-label="Line chart of monthly General Fund receipts and the forecast, ${esc(first.label)} to ${esc(last.label)}. The table below has every value.">
        <g class="grid">${grid}</g>
        <g class="axis">${yAxis}${xAxis}</g>
        <path d="${path("forecast")}" class="line-forecast"/>
        ${lone}
        <path d="${path("actual")}" class="line-actual"/>
        ${revMarks}
        ${ends}
        <g class="hover" style="display:none">
          <line class="cross" y1="${m.top}" y2="${m.top + ih}"/>
          <circle class="dot-forecast" r="4.5"/>
          <circle class="dot-actual" r="5"/>
        </g>
        <rect class="hit" x="${m.left - 10}" y="${m.top}" width="${iw + 20}" height="${ih}" fill="transparent"/>
      </svg>
      <div class="tip" role="status" aria-live="polite" style="display:none"></div>`;
    svgEl = chartEl.querySelector("svg");
    tipEl = chartEl.querySelector(".tip");
    geom = { rows, x, y, m, iw, ih, W, H, revs };
    wireHover();
    if (state.active != null) {
      const idx = rows.findIndex((r) => r.month === state.active);
      if (idx >= 0) show(idx); else state.active = null;
    }
  }

  function indexAt(clientX) {
    const box = svgEl.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * geom.W;
    const n = geom.rows.length;
    const t = (sx - geom.m.left) / geom.iw;
    return Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
  }

  function show(i) {
    const r = geom.rows[i];
    state.active = r.month;
    const g = svgEl.querySelector(".hover");
    g.style.display = "";
    const cx = geom.x(i);
    const cross = g.querySelector(".cross");
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
    const da = g.querySelector(".dot-actual"), df = g.querySelector(".dot-forecast");
    da.setAttribute("cx", cx); da.setAttribute("cy", geom.y(r.actual));
    if (r.forecast != null) { df.style.display = ""; df.setAttribute("cx", cx); df.setAttribute("cy", geom.y(r.forecast)); }
    else df.style.display = "none";

    let fine = "";
    if (r.source === "pre_revision") fine = "The state revised its forecast just before reporting this month. This is the forecast from before the revision; the state's release shows the month at 0%.";
    else if (r.source === "unavailable") fine = "No forecast is available for this month.";
    if (geom.revs.has(r.month) && r.source !== "pre_revision") fine = (fine ? fine + " " : "") + "The state revised its forecast before reporting this month.";
    tipEl.innerHTML = `
      <div class="when">${esc(r.label)}</div>
      <div class="row"><span>Actual</span><span>${esc(money(r.actual))}</span></div>
      <div class="row"><span>Forecast</span><span>${esc(money(r.forecast))}</span></div>
      ${r.diff != null ? `<div class="row"><span>Difference</span><span>${esc(money(r.diff, true))} (${esc(pct(r.pct))})</span></div>` : ""}
      ${fine ? `<div class="fine">${esc(fine)}</div>` : ""}`;
    tipEl.style.display = "";
    // place the tip beside the crosshair, inside the chart
    const box = svgEl.getBoundingClientRect();
    const scale = box.width / geom.W;
    const px = cx * scale;
    const tw = tipEl.offsetWidth;
    let left = px + 14;
    if (left + tw > box.width) left = px - tw - 14;
    if (left < 0) left = Math.max(0, Math.min(box.width - tw, px - tw / 2));
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${Math.max(0, geom.m.top * scale)}px`;
  }

  function hide() {
    const g = svgEl && svgEl.querySelector(".hover");
    if (g) g.style.display = "none";
    if (tipEl) tipEl.style.display = "none";
    state.active = null;
  }

  function wireHover() {
    const hit = svgEl.querySelector(".hit");
    hit.addEventListener("pointermove", (e) => show(indexAt(e.clientX)));
    hit.addEventListener("pointerdown", (e) => show(indexAt(e.clientX)));
    hit.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });
    svgEl.addEventListener("keydown", (e) => {
      const n = geom.rows.length;
      let i = state.active ? geom.rows.findIndex((r) => r.month === state.active) : n - 1;
      if (e.key === "ArrowLeft") i = Math.max(0, i - 1);
      else if (e.key === "ArrowRight") i = Math.min(n - 1, i + 1);
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = n - 1;
      else if (e.key === "Escape") { hide(); return; }
      else return;
      e.preventDefault();
      show(i);
    });
    svgEl.addEventListener("focus", () => { if (!state.active) show(geom.rows.length - 1); });
    svgEl.addEventListener("blur", hide);
  }

  // ---------- table ----------
  function renderTable() {
    const rows = state.rows.slice().reverse();
    const body = rows.map((r) => {
      const note = r.source === "pre_revision" ? " *" : "";
      const cls = r.diff == null ? "" : r.diff < 0 ? "down" : r.diff > 0 ? "up" : "";
      return `<tr><th scope="row">${esc(r.label)}</th><td class="n">${esc(money(r.actual))}</td><td class="n">${r.forecast == null ? '<span class="muted">None</span>' : esc(money(r.forecast)) + note}</td><td class="n ${cls}">${r.diff == null ? "" : esc(money(r.diff, true))}</td><td class="n ${cls}">${esc(pct(r.pct))}</td></tr>`;
    }).join("");
    document.getElementById("table").innerHTML = `
      <table>
        <caption>${rows.length} months, newest first. * Forecast from before the state revised it.</caption>
        <thead><tr><th scope="col">Month</th><th scope="col" class="n">Actual</th><th scope="col" class="n">Forecast</th><th scope="col" class="n">Difference</th><th scope="col" class="n">Percent</th></tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  }

  // ---------- downloads ----------
  function download() {
    const rows = visibleRows();
    const head = ["month", "actual_net_receipts", "forecast_net_receipts", "difference", "percent_difference", "forecast_source"];
    const lines = [head.join(",")].concat(rows.map((r) => [r.month, r.actual ?? "", r.forecast ?? "", r.diff ?? "", r.pct ?? "", r.source].join(",")));
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nebraska-general-fund-${rows[0].month}-to-${rows[rows.length - 1].month}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- start ----------
  document.querySelectorAll(".range button").forEach((b) => {
    b.addEventListener("click", () => {
      state.range = b.dataset.range;
      document.querySelectorAll(".range button").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
      drawChart();
    });
  });
  document.getElementById("dl-view").addEventListener("click", download);
  let rt;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(drawChart, 120); });

  fetch("data/monthly_chart.csv")
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then((text) => {
      state.rows = parseCSV(text).map(clean).filter((r) => r.actual != null).sort((a, b) => a.month.localeCompare(b.month));
      const last = state.rows[state.rows.length - 1];
      document.getElementById("asof").textContent = `Covers ${state.rows[0].label} through ${last.label}, the newest month the state has reported. The app checks for a new release each day in the middle of the month.`;
      renderStats();
      drawChart();
      renderTable();
    })
    .catch(() => {
      chartEl.innerHTML = '<p class="note">The data did not load. Try reloading the page.</p>';
    });
})();
