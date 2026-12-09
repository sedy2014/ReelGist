/**
 * ReelGist — Frontend Application
 * Talks to Flask backend at localhost:5050
 */

const API = "http://localhost:5050";

// ── State ────────────────────────────────────────────────────────────────────
let currentResult = null;
let libraryData   = [];
let showQuotes    = localStorage.getItem("reelgist.showQuotes") !== "false";
let elapsedTimer  = null;
let lastFocusedEl = null;

// ── DOM refs ─────────────────────────────────────────────────────────────────
const urlInput       = document.getElementById("url-input");
const clearUrlBtn    = document.getElementById("clear-url-btn");
const pasteBtn       = document.getElementById("paste-btn");
const processBtn     = document.getElementById("process-btn");
const urlError       = document.getElementById("url-error");
const statusCard     = document.getElementById("status-card");
const elapsedTimeEl  = document.getElementById("elapsed-time");
const progressBar    = document.getElementById("progress-bar");
const resultCard     = document.getElementById("result-card");
const searchInput    = document.getElementById("search-input");
const libraryGrid    = document.getElementById("library-grid");
const reelCount      = document.getElementById("reel-count");
const modalOverlay   = document.getElementById("modal-overlay");
const modalBox       = document.getElementById("modal-box");
const modalClose     = document.getElementById("modal-close");
const toastEl        = document.getElementById("toast");
let toastTimer       = null;

// ── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  registerSW();
  handleShareTarget();
  bindTabs();
  bindProcessForm();
  bindModal();
  bindSearch();
  syncFromHash();
  window.addEventListener("hashchange", syncFromHash);
});

// ── Service Worker ───────────────────────────────────────────────────────────
function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

// ── Share Target (Android share sheet) ───────────────────────────────────────
function handleShareTarget() {
  const params = new URLSearchParams(window.location.search);
  const sharedText = params.get("text") || "";
  const sharedUrl  = params.get("url")  || "";

  let instagramUrl = sharedUrl;

  // Instagram often embeds the link in the "text" field
  if (!instagramUrl || !instagramUrl.includes("instagram.com")) {
    instagramUrl = extractInstagramUrl(sharedText) || instagramUrl;
  }

  if (instagramUrl && instagramUrl.includes("instagram.com")) {
    urlInput.value = instagramUrl;
    // Clear the query string from address bar without reload
    history.replaceState({}, "", "/");
    // Auto-trigger after a brief pause so the UI renders first
    setTimeout(() => processBtn.click(), 400);
  }
}

function extractInstagramUrl(text) {
  const match = text.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s"')]+/);
  return match ? match[0] : null;
}

// ── Tab navigation & hash routing ────────────────────────────────────────────
function activateTab(tab, updateHash = true) {
  document.querySelectorAll(".tab-btn, .bottom-nav-btn").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab-pane").forEach(p =>
    p.classList.toggle("active", p.id === `tab-${tab}`));
  if (updateHash) {
    const targetHash = tab === "library" ? "#library" : "";
    if (window.location.hash !== targetHash) {
      history.replaceState(null, "", targetHash || window.location.pathname + window.location.search);
    }
  }
  if (tab === "library") return loadLibrary();
  return Promise.resolve();
}

function bindTabs() {
  document.querySelectorAll(".tab-btn, .bottom-nav-btn").forEach(btn => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });
}

async function syncFromHash() {
  const hash = window.location.hash;
  if (hash === "#library") {
    closeModal(false);
    await activateTab("library", false);
  } else if (hash.startsWith("#reel/")) {
    const id = Number(hash.slice(6));
    await activateTab("library", false);
    const reel = libraryData.find(r => r.id === id);
    if (reel) openModal(reel, false);
  } else {
    closeModal(false);
    await activateTab("process", false);
  }
}

// ── Process form ─────────────────────────────────────────────────────────────
function syncClearBtn() {
  clearUrlBtn.classList.toggle("hidden", !urlInput.value);
}

function bindProcessForm() {
  processBtn.addEventListener("click", handleProcess);
  urlInput.addEventListener("input", syncClearBtn);
  urlInput.addEventListener("keydown", e => {
    if (e.key === "Enter") handleProcess();
  });
  clearUrlBtn.addEventListener("click", () => {
    urlInput.value = "";
    urlError.classList.add("hidden");
    syncClearBtn();
    urlInput.focus();
  });
  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        urlInput.value = extractInstagramUrl(text) || text.trim();
        urlError.classList.add("hidden");
        syncClearBtn();
      }
      urlInput.focus();
    } catch {
      showUrlError("Clipboard access denied — paste directly into the box.");
      urlInput.focus();
    }
  });
  syncClearBtn();
}

let processing = false;

async function handleProcess() {
  if (processing) return;  // Enter key bypasses the disabled button
  const url = urlInput.value.trim();
  urlError.classList.add("hidden");

  if (!url) {
    showUrlError("Please enter an Instagram Reel URL.");
    return;
  }
  if (!url.includes("instagram.com")) {
    showUrlError("URL must be from instagram.com");
    return;
  }

  processing = true;
  resultCard.classList.add("hidden");
  showStatus(true);
  progressBar.classList.add("indeterminate");
  processBtn.disabled = true;

  try {
    const res = await fetch(`${API}/api/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });

    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error body */ }

    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);

    currentResult = data;
    showStatus(false);
    renderResult(data);

  } catch (err) {
    showStatus(false);
    const msg = err instanceof TypeError
      ? "Cannot reach the backend. Is it running on port 5050?"
      : err.message;
    showUrlError(`Error: ${msg}`);
  } finally {
    progressBar.classList.remove("indeterminate");
    processing = false;
    processBtn.disabled = false;
  }
}

function showUrlError(msg) {
  urlError.textContent = msg;
  urlError.classList.remove("hidden");
}

function showStatus(show) {
  statusCard.classList.toggle("hidden", !show);
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
  if (show) {
    const startedAt = Date.now();
    elapsedTimeEl.textContent = "0s";
    elapsedTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      elapsedTimeEl.textContent = `${secs}s`;
    }, 1000);
  }
}

// ── Result rendering ──────────────────────────────────────────────────────────
function bindThumbFallback(imgEl) {
  imgEl.onerror = () => {
    const ph = document.createElement("div");
    ph.className = imgEl.classList.contains("lib-thumb") ? "lib-thumb thumb-fallback" : "reel-thumb thumb-fallback";
    ph.textContent = "🎬";
    imgEl.replaceWith(ph);
  };
}

function renderResult(data) {
  const metaEl = resultCard.querySelector(".reel-meta");
  const thumbHtml = data.thumbnail
    ? `<img id="reel-thumb" class="reel-thumb" src="${escHtml(data.thumbnail)}" alt="thumbnail" loading="lazy" />`
    : `<div class="reel-thumb thumb-fallback">🎬</div>`;
  metaEl.innerHTML = `
    ${thumbHtml}
    <div class="reel-info">
      <div id="reel-title" class="reel-title">${escHtml(data.title || "Instagram Reel")}</div>
      <div id="reel-uploader" class="reel-uploader">${data.uploader ? `@${escHtml(data.uploader)}` : ""}</div>
      <div id="reel-duration" class="reel-duration">${escHtml(metaLine(data))}</div>
    </div>
  `;
  const thumbImg = document.getElementById("reel-thumb");
  if (thumbImg) bindThumbFallback(thumbImg);

  document.getElementById("cached-badge").classList.toggle("hidden", !data.cached);

  // Gist card (falls back to plain summary text for older reels)
  const summaryEl = document.getElementById("summary-content");
  renderCard(summaryEl, data, "transcript-content");
  bindQuotesToggle(document.getElementById("toggle-quotes-btn"), summaryEl);
  document.getElementById("truncated-note").classList.toggle("hidden", !data.truncated);

  // Transcript
  renderTranscriptBlock("transcript-content", data);

  // Copy buttons
  const copyBtn = document.getElementById("copy-summary-btn");
  copyBtn.onclick = () => copyText(data.summary, copyBtn);
  const copyMdBtn = document.getElementById("copy-md-btn");
  copyMdBtn.onclick = () => copyText(cardToMarkdown(data), copyMdBtn);

  // Open link
  document.getElementById("open-reel-link").href = data.url;

  resultCard.classList.remove("hidden");
  resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

function metaLine(data) {
  const parts = [];
  if (data.duration) parts.push(`⏱ ${formatDuration(data.duration)}`);
  if (data.language && !["en", "english"].includes(data.language)) {
    const lang = data.language.charAt(0).toUpperCase() + data.language.slice(1);
    parts.push(`🌐 ${lang}${data.transcript_en ? " · English translation available" : ""}`);
  }
  return parts.join("   ");
}

// ── Gist card ─────────────────────────────────────────────────────────────────
const SNIPPET_LABELS = { prompt: "Prompt", command: "Command", code: "Code", setting: "Setting", url: "URL", other: "Snippet" };

function tsChip(t) {
  return typeof t === "number"
    ? `<button class="ts-chip" data-t="${t}" title="Jump to this moment in the transcript">${formatTime(t)}</button>`
    : "";
}

function unverifiedBadge(item) {
  return item.verified === false
    ? `<span class="unverified" title="This quote was not found word for word in the transcript. Check it before relying on it.">unverified</span>`
    : "";
}

function evidenceLine(item) {
  if (!item.evidence) return "";
  const clickable = typeof item.t === "number" ? ` data-t="${item.t}" title="Jump to quote in transcript"` : "";
  return `<div class="gist-evidence${clickable ? " clickable" : ""}"${clickable}>“${escHtml(item.evidence)}”</div>`;
}

function bindQuotesToggle(btn, container) {
  if (!btn || !container) return;
  const apply = () => {
    container.classList.toggle("hide-quotes", !showQuotes);
    btn.textContent = showQuotes ? "💬 Hide quotes" : "💬 Show quotes";
  };
  apply();
  btn.onclick = () => {
    showQuotes = !showQuotes;
    localStorage.setItem("reelgist.showQuotes", String(showQuotes));
    document.querySelectorAll("#toggle-quotes-btn, #modal-toggle-quotes-btn").forEach(b => {
      b.textContent = showQuotes ? "💬 Hide quotes" : "💬 Show quotes";
    });
    document.querySelectorAll("#summary-content, #modal-summary").forEach(c => {
      c.classList.toggle("hide-quotes", !showQuotes);
    });
  };
}

function cardToMarkdown(data) {
  const title = data.title || "Instagram Reel";
  const by = data.uploader ? ` by @${data.uploader}` : "";
  const lines = [`# ${title}${by}`, "", `Source: ${data.url}`];
  const card = data.card;
  if (!card) {
    lines.push("", data.summary || "");
    return lines.join("\n");
  }
  lines.push("", `**TL;DR:** ${card.tldr}`);
  const ts = t => (typeof t === "number" ? ` \`[${formatTime(t)}]\`` : "");
  if (card.steps?.length) {
    lines.push("", "## Steps", ...card.steps.map((s, i) => `${i + 1}. ${s.text}${ts(s.t)}`));
  }
  if (card.tools?.length) {
    lines.push("", "## Tools & Resources", ...card.tools.map(t => `- **${t.name}** — ${t.what}${ts(t.t)}`));
  }
  if (card.snippets?.length) {
    lines.push("", "## Prompts & Commands");
    card.snippets.forEach(sn => {
      lines.push("", `*${SNIPPET_LABELS[sn.kind] || "Snippet"}*${ts(sn.t)}`, "```", sn.text, "```");
    });
  }
  if (card.insights?.length) {
    lines.push("", "## Insights", ...card.insights.map(s => `- ${s.text}${ts(s.t)}`));
  }
  if (card.warnings?.length) {
    lines.push("", "## Warnings", ...card.warnings.map(s => `- ${s.text}${ts(s.t)}`));
  }
  if (card.missing?.length) {
    lines.push("", "## What's Missing", ...card.missing.map(m => `- ${m}`));
  }
  return lines.join("\n");
}

function itemList(items, ordered) {
  const rows = items.map(it => `
    <li>
      <span class="gist-text">${escHtml(it.text)}</span> ${tsChip(it.t)} ${unverifiedBadge(it)}
      ${evidenceLine(it)}
    </li>`).join("");
  return ordered ? `<ol class="gist-list">${rows}</ol>` : `<ul class="gist-list">${rows}</ul>`;
}

function section(title, body, extraClass = "") {
  return `<section class="gist-sec ${extraClass}"><h4>${title}</h4>${body}</section>`;
}

function renderCard(container, data, transcriptId) {
  const card = data.card;
  if (!card) {
    container.classList.remove("gist-card");
    container.textContent = data.summary || "(no summary)";
    return;
  }
  container.classList.add("gist-card");

  let html = `<p class="gist-tldr">${escHtml(card.tldr)}</p>`;
  if (card.steps?.length) html += section("✅ Steps", itemList(card.steps, true));
  if (card.tools?.length) {
    html += section("🧰 Tools & resources", `<ul class="gist-list">${card.tools.map(t => `
      <li>
        <strong>${escHtml(t.name)}</strong> — ${escHtml(t.what)} ${tsChip(t.t)} ${unverifiedBadge(t)}
        ${evidenceLine(t)}
      </li>`).join("")}</ul>`);
  }
  if (card.snippets?.length) {
    html += section("⌨️ Prompts & commands (as spoken)", card.snippets.map((sn, i) => `
      <div class="gist-snippet">
        <div class="gist-snippet-head">
          <span class="snippet-kind">${SNIPPET_LABELS[sn.kind] || "Snippet"}</span>
          ${tsChip(sn.t)} ${unverifiedBadge(sn)}
          <button class="copy-btn snippet-copy" data-i="${i}">📋 Copy</button>
        </div>
        <code>${escHtml(sn.text)}</code>
      </div>`).join(""));
  }
  if (card.insights?.length) html += section("💡 Insights", itemList(card.insights, false));
  if (card.warnings?.length) html += section("⚠️ Warnings", itemList(card.warnings, false));
  html += section("❓ What's missing from this reel",
    card.missing?.length
      ? `<ul class="gist-list">${card.missing.map(m => `<li>${escHtml(m)}</li>`).join("")}</ul>`
      : `<p class="gist-none">Nothing obviously missing: everything referenced was said in the reel.</p>`,
    "gist-missing");

  container.innerHTML = html;

  container.querySelectorAll(".ts-chip, .gist-evidence.clickable").forEach(btn =>
    btn.addEventListener("click", () => jumpToTime(transcriptId, parseFloat(btn.dataset.t))));
  container.querySelectorAll(".snippet-copy").forEach(btn =>
    btn.addEventListener("click", () => copyText(card.snippets[+btn.dataset.i].text, btn)));
}

// ── Transcript (original / English) ───────────────────────────────────────────
function renderTranscriptBlock(containerId, data) {
  const el = document.getElementById(containerId);
  el.innerHTML = "";
  const hasEnglish = (data.segments_en && data.segments_en.length) || data.transcript_en;

  const rows = document.createElement("div");
  rows.className = "transcript-rows";

  if (hasEnglish) {
    const bar = document.createElement("div");
    bar.className = "transcript-lang-toggle";
    bar.innerHTML = `
      <button class="lang-btn active" data-view="original">Original (${escHtml(data.language || "original")})</button>
      <button class="lang-btn" data-view="english">English</button>`;
    bar.querySelectorAll(".lang-btn").forEach(btn => btn.addEventListener("click", () => {
      bar.querySelectorAll(".lang-btn").forEach(b => b.classList.toggle("active", b === btn));
      if (btn.dataset.view === "english") fillTranscript(rows, data.segments_en, data.transcript_en);
      else fillTranscript(rows, data.segments, data.transcript);
    }));
    el.appendChild(bar);
  }

  el.appendChild(rows);
  fillTranscript(rows, data.segments, data.transcript);
}

function fillTranscript(el, segments, plainText) {
  el.innerHTML = "";

  if (segments && segments.length > 0) {
    segments.forEach(seg => {
      const row = document.createElement("div");
      row.className = "transcript-segment";
      row.dataset.start = seg.start;
      row.innerHTML = `
        <span class="seg-time">${formatTime(seg.start)}</span>
        <span class="seg-text">${escHtml(seg.text)}</span>
      `;
      el.appendChild(row);
    });
  } else if (plainText) {
    const p = document.createElement("p");
    p.className = "transcript-plain";
    p.textContent = plainText;
    el.appendChild(p);
  } else {
    el.textContent = "(No transcript available)";
  }
}

function jumpToTime(transcriptId, t) {
  const container = document.getElementById(transcriptId);
  if (!container) return;
  const details = container.closest("details");
  if (details) details.open = true;

  // Evidence timestamps refer to the original transcript
  const origBtn = container.querySelector('.lang-btn[data-view="original"]');
  if (origBtn && !origBtn.classList.contains("active")) origBtn.click();

  const rows = [...container.querySelectorAll(".transcript-segment")];
  if (!rows.length) return;
  let target = rows[0];
  for (const r of rows) {
    if (parseFloat(r.dataset.start) <= t + 0.05) target = r; else break;
  }
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.classList.remove("flash");
  void target.offsetWidth;  // restart the highlight animation
  target.classList.add("flash");
}

// ── Library ───────────────────────────────────────────────────────────────────
async function loadLibrary() {
  try {
    const res = await fetch(`${API}/api/library`);
    libraryData = await res.json();
    renderLibrary(libraryData);
  } catch {
    libraryGrid.innerHTML = `<p class="empty-state">⚠️ Cannot reach backend. Is it running on port 5050?</p>`;
  }
}

function renderLibrary(reels) {
  reelCount.textContent = reels.length ? `${reels.length} reel${reels.length !== 1 ? "s" : ""}` : "";
  libraryGrid.innerHTML = "";

  if (!reels.length) {
    libraryGrid.innerHTML = `<p class="empty-state">No reels saved yet. Analyse a reel to get started!</p>`;
    return;
  }

  reels.forEach((reel, idx) => {
    const card = document.createElement("div");
    card.className = "library-card";
    card.style.setProperty("--i", idx);
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Open ${reel.title || "Instagram Reel"}`);

    const previewText = reel.card?.tldr || stripEmoji(reel.summary || "");
    const pills = [];
    if (reel.language && !["en", "english"].includes(reel.language)) {
      pills.push(`<span class="lib-pill">🌐 ${escHtml(reel.language)}</span>`);
    }
    if (reel.card?.tools?.length) {
      pills.push(`<span class="lib-pill">🧰 ${reel.card.tools.length} tool${reel.card.tools.length > 1 ? "s" : ""}</span>`);
    }
    if (reel.card?.snippets?.length) {
      pills.push(`<span class="lib-pill">⌨️ ${reel.card.snippets.length}</span>`);
    }

    card.innerHTML = `
      <div class="lib-thumb-wrap">
        ${reel.thumbnail
          ? `<img class="lib-thumb" src="${escHtml(reel.thumbnail)}" alt="" loading="lazy" />`
          : `<div class="lib-thumb thumb-fallback">🎬</div>`}
        ${reel.duration ? `<span class="lib-duration-badge">${formatDuration(reel.duration)}</span>` : ""}
      </div>
      <div class="lib-body">
        <div class="lib-title">${escHtml(reel.title || "Instagram Reel")}</div>
        ${reel.uploader ? `<div class="lib-uploader">@${escHtml(reel.uploader)}</div>` : ""}
        <div class="lib-preview">${escHtml(previewText.slice(0, 200))}</div>
        ${pills.length ? `<div class="lib-pills">${pills.join("")}</div>` : ""}
        <div class="lib-date">${formatDate(reel.created_at)}</div>
      </div>
    `;
    const img = card.querySelector("img.lib-thumb");
    if (img) bindThumbFallback(img);
    card.addEventListener("click", () => openModal(reel));
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openModal(reel);
      }
    });
    libraryGrid.appendChild(card);
  });
}

// ── Search ────────────────────────────────────────────────────────────────────
function bindSearch() {
  searchInput.addEventListener("input", () => {
    const q = searchInput.value.toLowerCase();
    if (!q) { renderLibrary(libraryData); return; }
    const filtered = libraryData.filter(r =>
      (r.title || "").toLowerCase().includes(q) ||
      (r.uploader || "").toLowerCase().includes(q) ||
      (r.summary || "").toLowerCase().includes(q) ||
      (r.transcript || "").toLowerCase().includes(q) ||
      (r.transcript_en || "").toLowerCase().includes(q)
    );
    renderLibrary(filtered);
  });
}

// ── Modal ─────────────────────────────────────────────────────────────────────
function bindModal() {
  modalClose.addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", e => {
    if (e.target === modalOverlay) closeModal();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeModal();
  });

  // Swipe down to dismiss bottom sheet on mobile
  let startY = null;
  let deltaY = 0;
  modalBox.addEventListener("touchstart", e => {
    if (modalBox.scrollTop <= 0 && e.touches.length === 1) {
      startY = e.touches[0].clientY;
      deltaY = 0;
      modalBox.style.transition = "none";
    }
  }, { passive: true });
  modalBox.addEventListener("touchmove", e => {
    if (startY === null) return;
    deltaY = e.touches[0].clientY - startY;
    if (deltaY > 0 && modalBox.scrollTop <= 0) {
      modalBox.style.transform = `translateY(${deltaY}px)`;
    }
  }, { passive: true });
  modalBox.addEventListener("touchend", () => {
    if (startY === null) return;
    modalBox.style.transition = "";
    if (deltaY > 90) {
      modalBox.style.transform = "";
      closeModal();
    } else {
      modalBox.style.transform = "";
    }
    startY = null;
    deltaY = 0;
  });
}

function openModal(reel, updateHash = true) {
  lastFocusedEl = document.activeElement;
  // Meta
  document.getElementById("modal-meta").innerHTML = `
    ${reel.thumbnail
      ? `<img id="modal-thumb" class="reel-thumb" src="${escHtml(reel.thumbnail)}" alt="" />`
      : `<div class="reel-thumb thumb-fallback">🎬</div>`}
    <div class="reel-info">
      <div class="reel-title">${escHtml(reel.title || "Instagram Reel")}</div>
      ${reel.uploader ? `<div class="reel-uploader">@${escHtml(reel.uploader)}</div>` : ""}
      ${metaLine(reel) ? `<div class="reel-duration">${escHtml(metaLine(reel))}</div>` : ""}
    </div>
  `;
  const modalThumb = document.getElementById("modal-thumb");
  if (modalThumb) bindThumbFallback(modalThumb);

  // Gist card
  const modalSummaryEl = document.getElementById("modal-summary");
  renderCard(modalSummaryEl, reel, "modal-transcript");
  bindQuotesToggle(document.getElementById("modal-toggle-quotes-btn"), modalSummaryEl);
  document.getElementById("modal-truncated-note").classList.toggle("hidden", !reel.truncated);

  // Transcript
  renderTranscriptBlock("modal-transcript", reel);

  // Buttons
  const copyBtn = document.getElementById("modal-copy-btn");
  copyBtn.onclick = () => copyText(reel.summary, copyBtn);
  const copyMdBtn = document.getElementById("modal-copy-md-btn");
  copyMdBtn.onclick = () => copyText(cardToMarkdown(reel), copyMdBtn);

  document.getElementById("modal-open-link").href = reel.url;

  const delBtn = document.getElementById("modal-delete-btn");
  delBtn.onclick = () => deleteReel(reel.id);

  if (updateHash && reel.id) {
    history.replaceState(null, "", `#reel/${reel.id}`);
  }

  modalOverlay.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  modalClose.focus();
}

function closeModal(updateHash = true) {
  if (modalOverlay.classList.contains("hidden")) return;
  modalOverlay.classList.add("hidden");
  document.body.style.overflow = "";
  if (updateHash && window.location.hash.startsWith("#reel/")) {
    history.replaceState(null, "", "#library");
  }
  if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
    lastFocusedEl.focus();
    lastFocusedEl = null;
  }
}

async function deleteReel(id) {
  if (!confirm("Delete this reel from your library?")) return;
  try {
    const res = await fetch(`${API}/api/library/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`Delete failed (${res.status})`);
    closeModal();
    showToast("Removed from library");
    loadLibrary();
  } catch (err) {
    showToast(`Could not delete reel: ${err.message}`);
  }
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2400);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function formatDuration(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatTime(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDate(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric"
  });
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripEmoji(str) {
  // Remove emoji for the preview blurb
  return str.replace(/[\u{1F300}-\u{1FFFF}✅💡⚠️•*]/gu, "").trim();
}

async function copyText(text, btn) {
  const originalLabel = btn ? (btn.dataset.label || btn.textContent) : "";
  if (btn && !btn.dataset.label) btn.dataset.label = originalLabel;
  try {
    await navigator.clipboard.writeText(text || "");
    if (btn) {
      btn.textContent = "✓ Copied!";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = originalLabel;
        btn.classList.remove("copied");
      }, 2000);
    }
    showToast("Copied to clipboard");
  } catch {
    // fallback
    const ta = document.createElement("textarea");
    ta.value = text || "";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

