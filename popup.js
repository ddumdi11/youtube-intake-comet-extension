// Orchestrierung im Popup-Kontext (hat User-Geste + File System Access API).

import { discoverBaseUrl, rediscover } from "./lib/discovery.js";
import { processUrl } from "./lib/intake.js";
import {
  extractVideoId,
  buildFilename,
  isYouTubeVideoUrl,
  canonicalWatchUrl,
  sleep,
} from "./lib/util.js";
import { buildNoteContent, summarizeWarnings, classifyWarning } from "./lib/note.js";
import { initLog, logLine, getLogText, clearLog } from "./lib/logger.js";
import {
  getStoredVaultHandle,
  pickVaultDirectory,
  clearVaultDirectory,
  verifyPermission,
  writeNote,
} from "./lib/vault.js";

const IN_WINDOW = new URLSearchParams(location.search).get("window") === "1";
const CFG_KEY = "intake_cfg";
const LOCK_KEY = "block_until";
const MAX_NOPROGRESS_CYCLES = 3;

const els = {
  serviceStatus: document.getElementById("service-status"),
  vaultStatus: document.getElementById("vault-status"),
  base: document.getElementById("base"),
  jitter: document.getElementById("jitter"),
  unit: document.getElementById("unit"),
  baseNotx: document.getElementById("base-notx"),
  jitterNotx: document.getElementById("jitter-notx"),
  lockout: document.getElementById("lockout"),
  drip: document.getElementById("drip"),
  closeNotx: document.getElementById("close-notx"),
  lockBanner: document.getElementById("lock-banner"),
  pickVault: document.getElementById("pick-vault"),
  run: document.getElementById("run"),
  stop: document.getElementById("stop"),
  summary: document.getElementById("summary"),
  results: document.getElementById("results"),
  openWindow: document.getElementById("open-window"),
  clearLock: document.getElementById("clear-lock"),
  rediscover: document.getElementById("rediscover"),
  forgetVault: document.getElementById("forget-vault"),
  copyLog: document.getElementById("copy-log"),
  clearLog: document.getElementById("clear-log"),
};

let vaultHandle = null;
let baseUrl = null;
let lockedUntil = 0;
let running = false;
let cancelRequested = false;
let firstRequestDone = false;
let lastNoTranscript = false;
let currentStep = "";

// ---------- Status-Anzeige ----------

function setService(text, cls) {
  els.serviceStatus.textContent = text;
  els.serviceStatus.className = "value " + (cls || "muted");
}
function setVault(text, cls) {
  els.vaultStatus.textContent = text;
  els.vaultStatus.className = "value " + (cls || "muted");
}
function isLocked() {
  return lockedUntil && Date.now() < lockedUntil;
}
function updateRunEnabled() {
  els.run.disabled = running || !(vaultHandle && baseUrl) || isLocked();
}
function setRunning(on) {
  running = on;
  els.run.className = "btn btn-primary" + (on ? " hidden" : "");
  els.stop.className = "btn btn-secondary" + (on ? "" : " hidden");
  updateRunEnabled();
}

async function refreshService() {
  setService("wird geprueft …", "muted");
  baseUrl = await discoverBaseUrl();
  if (baseUrl) setService("online (" + baseUrl + ")", "ok");
  else setService("nicht gefunden – laeuft der Service?", "err");
  updateRunEnabled();
}

async function refreshVault() {
  vaultHandle = await getStoredVaultHandle();
  if (!vaultHandle) {
    setVault("kein Ordner gewaehlt", "warn");
  } else {
    const ok = await verifyPermission(vaultHandle, false);
    setVault(vaultHandle.name + (ok ? "" : " (Freigabe noetig)"), ok ? "ok" : "warn");
  }
  updateRunEnabled();
}

// ---------- Lockout ----------

async function loadLock() {
  try {
    const obj = await chrome.storage.local.get(LOCK_KEY);
    lockedUntil = Number.isFinite(obj[LOCK_KEY]) ? obj[LOCK_KEY] : 0;
  } catch { lockedUntil = 0; }
  renderLock();
}
async function setLock(ms) {
  if (!ms) return;
  lockedUntil = Date.now() + ms;
  try { await chrome.storage.local.set({ [LOCK_KEY]: lockedUntil }); } catch { /* ignore */ }
  renderLock();
}
async function clearLock() {
  lockedUntil = 0;
  try { await chrome.storage.local.remove(LOCK_KEY); } catch { /* ignore */ }
  renderLock();
}
function renderLock() {
  if (isLocked()) {
    const until = new Date(lockedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    els.lockBanner.textContent = "IP-Cooldown aktiv – gesperrt bis ca. " + until +
      ". Bitte erst danach erneut versuchen (oder „Sperre aufheben“).";
    els.lockBanner.className = "lock-banner";
    els.clearLock.className = "link-btn";
  } else {
    els.lockBanner.className = "lock-banner hidden";
    els.clearLock.className = "link-btn hidden";
  }
  updateRunEnabled();
}

// ---------- Konfiguration ----------

function rawCfg() {
  return {
    base: els.base.value,
    jitter: els.jitter.value,
    unit: els.unit.value,
    baseNotx: els.baseNotx.value,
    jitterNotx: els.jitterNotx.value,
    lockout: els.lockout.value,
    drip: els.drip.checked,
    closeNotx: els.closeNotx.checked,
  };
}
function computeCfg() {
  const u = els.unit.value === "min" ? 60000 : 1000;
  return {
    baseMs: Math.max(0, (parseFloat(els.base.value) || 0) * u),
    jitterMs: Math.max(0, (parseFloat(els.jitter.value) || 0) * u),
    noTxBaseMs: Math.max(0, (parseFloat(els.baseNotx.value) || 0) * u),
    noTxJitterMs: Math.max(0, (parseFloat(els.jitterNotx.value) || 0) * u),
    lockoutMs: Math.max(0, (parseInt(els.lockout.value, 10) || 0) * 3600000),
    dripMode: !!els.drip.checked,
    closeNoTx: !!els.closeNotx.checked,
  };
}
async function loadCfg() {
  try {
    const obj = await chrome.storage.local.get(CFG_KEY);
    const c = obj[CFG_KEY];
    if (c) {
      if (c.base != null) els.base.value = c.base;
      if (c.jitter != null) els.jitter.value = c.jitter;
      if (c.unit) els.unit.value = c.unit;
      if (c.baseNotx != null) els.baseNotx.value = c.baseNotx;
      if (c.jitterNotx != null) els.jitterNotx.value = c.jitterNotx;
      if (c.lockout != null) els.lockout.value = c.lockout;
      if (typeof c.drip === "boolean") els.drip.checked = c.drip;
      if (typeof c.closeNotx === "boolean") els.closeNotx.checked = c.closeNotx;
    }
  } catch { /* ignore */ }
}
async function saveCfg() {
  try { await chrome.storage.local.set({ [CFG_KEY]: rawCfg() }); } catch { /* ignore */ }
}

/** Zufaelliger Abstand: Basis +/- Jitter (gleichverteilt), >= 0. */
function nextDelayMs(baseMs, jitterMs) {
  const d = baseMs + (Math.random() * 2 - 1) * jitterMs;
  return Math.max(0, Math.round(d));
}

// ---------- Ergebnis-Rendering ----------

function clearResults() {
  els.results.innerHTML = "";
  els.summary.className = "summary hidden";
  els.summary.textContent = "";
}
function addResult(badgeCls, badgeText, title, sub, subCls) {
  const li = document.createElement("li");
  const b = document.createElement("span");
  b.className = "badge " + badgeCls;
  b.textContent = badgeText;
  const box = document.createElement("div");
  const t = document.createElement("div");
  t.className = "r-title";
  t.textContent = title;
  box.appendChild(t);
  if (sub) {
    const s = document.createElement("div");
    s.className = "r-sub" + (subCls ? " " + subCls : "");
    s.textContent = sub;
    box.appendChild(s);
  }
  li.appendChild(b);
  li.appendChild(box);
  els.results.appendChild(li);
  els.results.scrollTop = els.results.scrollHeight;
}
function showSummary(text) {
  els.summary.textContent = text;
  els.summary.className = "summary";
}
function shorten(text, n) {
  if (!text) return "";
  return text.length > n ? text.slice(0, n - 1) + "…" : text;
}
function fmtClock(sec) {
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m + ":" + String(s).padStart(2, "0") + " min";
  }
  return sec + " s";
}

/** Cancelbarer Countdown mit Live-Anzeige in der Zusammenfassung. */
async function countdown(ms, reason) {
  currentStep = reason;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cancelRequested) return;
    const rem = Math.ceil((end - Date.now()) / 1000);
    showSummary(reason + " – warte " + fmtClock(rem) + " …");
    await sleep(Math.min(1000, end - Date.now()));
  }
}

/** True, wenn ein Ergebnis/Fehler auf einen YouTube-Block hindeutet. */
function isBlockSignal(data, err) {
  if (err && err.errorCode === "rate_limited") return true;
  if (data) {
    if (data.transcript_error_code === "rate_limited") return true;
    if (classifyWarning(data.warnings) === "ratelimit") return true;
  }
  return false;
}

/** True, wenn das Video definitiv kein Transkript hat (deaktiviert/keins vorhanden). */
function isNoTranscript(data) {
  if (data.transcript_error_code === "no_transcript") return true;
  return classifyWarning(data.warnings) === "none";
}

// ---------- Tabs sammeln ----------

async function collectYouTubeTabs(attempted) {
  const tabs = await chrome.tabs.query({});
  return tabs.filter((t) => {
    if (!t.url || !isYouTubeVideoUrl(t.url)) return false;
    const vid = extractVideoId(canonicalWatchUrl(t.url)) || t.url;
    return !attempted.has(vid);
  });
}

// ---------- Eine Charge verarbeiten (stoppt beim ersten Block) ----------

async function processBatch(tabs, cfg, attempted, totals) {
  let blocked = false;

  for (const tab of tabs) {
    if (cancelRequested) break;

    // Zufaelliger Abstand vor jeder Anfrage (ausser der allerersten).
    // Nach einem "kein Transkript"-Fall ein kuerzerer Abstand.
    if (firstRequestDone) {
      const d = lastNoTranscript
        ? nextDelayMs(cfg.noTxBaseMs, cfg.noTxJitterMs)
        : nextDelayMs(cfg.baseMs, cfg.jitterMs);
      if (d > 0) {
        await countdown(d, lastNoTranscript ? "Kurze Pause (kein Transkript)" : "Pause bis naechstes Video");
        if (cancelRequested) break;
      }
    }

    const url = canonicalWatchUrl(tab.url);
    const vid = extractVideoId(url) || tab.url;
    const shortTitle = (tab.title || url).replace(/ - YouTube$/, "");

    try {
      currentStep = "Verarbeite: " + shortTitle;
      showSummary(currentStep + " …");
      const data = await processUrl(baseUrl, url);
      firstRequestDone = true;
      const status = data.status || "complete";
      const blockHit = isBlockSignal(data, null);

      if (status === "complete" || status === "metadata_only") {
        const filename = buildFilename(data.title || shortTitle, extractVideoId(url) || extractVideoId(data.url || ""));
        const content = buildNoteContent(data);
        const written = await writeNote(vaultHandle, filename, content, true);

        if (status === "complete") {
          try { await chrome.tabs.remove(tab.id); } catch { /* schon zu */ }
          totals.saved++;
          attempted.add(vid);
          lastNoTranscript = false;
          addResult("ok", "OK", written, "gespeichert + Tab geschlossen");
          logLine("OK " + vid + " \u00b7 " + written);
        } else if (blockHit) {
          // Block: NICHT als erledigt markieren -> spaeter erneut versuchen
          totals.meta++;
          lastNoTranscript = false;
          addResult("warn", "BLOCK", written, "IP-Block (Transkript) – Tab bleibt offen", "warn");
          logLine("BLOCK " + vid + " (transcript-api)");
          blocked = true;
          break;
        } else if (isNoTranscript(data)) {
          // Definitiv kein Transkript -> Notiz speichern, Tab optional schliessen
          totals.meta++;
          attempted.add(vid);
          lastNoTranscript = true;
          logLine("KEINTX " + vid + (cfg.closeNoTx ? " (Tab zu)" : " (offen)"));
          if (cfg.closeNoTx) {
            try { await chrome.tabs.remove(tab.id); } catch { /* schon zu */ }
            addResult("warn", "KEIN TX", written, "kein Transkript – Tab geschlossen", "warn");
          } else {
            addResult("warn", "KEIN TX", written, "kein Transkript – Tab bleibt offen", "warn");
          }
        } else {
          // Sonstiger Transkript-Fehler (kein Block, kein definitives "keins") -> offen lassen
          totals.meta++;
          attempted.add(vid);
          lastNoTranscript = false;
          const metaReason = shorten(summarizeWarnings(data.warnings) || "Transkript-Fehler", 60);
          addResult("warn", "META", written, metaReason + " – Tab bleibt offen", "warn");
          logLine("META " + vid + " \u00b7 " + metaReason);
        }
      } else {
        totals.failed++;
        attempted.add(vid);
        lastNoTranscript = false;
        addResult("err", "FEHL", shortTitle, "Status: " + status + " – nicht gespeichert");
        logLine("FEHL " + vid + " status=" + status);
      }
    } catch (e) {
      firstRequestDone = true;
      if (isBlockSignal(null, e)) {
        lastNoTranscript = false;
        addResult("err", "BLOCK", shortTitle, "Rate-Limit (yt-dlp) – Tab bleibt offen", "warn");
        logLine("BLOCK " + vid + " (yt-dlp)");
        blocked = true;
        break;
      }
      totals.failed++;
      attempted.add(vid);
      lastNoTranscript = false;
      const code = e.errorCode ? " (" + e.errorCode + ")" : "";
      addResult("err", "FEHL", shortTitle, shorten((e.message || "Fehler") + code, 70) + " – Tab bleibt offen");
      logLine("FEHL " + vid + " \u00b7 " + (e.message || "Fehler") + code);
    }
  }

  return blocked;
}

// ---------- Hauptlauf (mit optionalem Drip-/Auto-Resume) ----------

async function run() {
  if (running) return;
  clearResults();
  cancelRequested = false;
  firstRequestDone = false;
  lastNoTranscript = false;

  if (isLocked()) { renderLock(); return; }
  if (!vaultHandle) { showSummary("Bitte zuerst einen Vault-Ordner waehlen."); return; }
  const permitted = await verifyPermission(vaultHandle, true);
  if (!permitted) { showSummary("Schreibrechte fuer den Vault wurden nicht erteilt."); await refreshVault(); return; }
  if (!baseUrl) {
    await refreshService();
    if (!baseUrl) { showSummary("Service nicht erreichbar. Laeuft youtube-intake-service?"); return; }
  }

  const cfg = computeCfg();
  await saveCfg();

  setRunning(true);
  logLine("RUN start – Abstand " + els.base.value + "\u00b1" + els.jitter.value + " " + els.unit.value + ", notx " + els.baseNotx.value + "\u00b1" + els.jitterNotx.value + ", drip=" + cfg.dripMode + ", closeNoTx=" + cfg.closeNoTx);
  const attempted = new Set();
  const totals = { saved: 0, meta: 0, failed: 0 };
  let cycle = 0;
  let noProgress = 0;
  let endReason = "done";

  try {
    while (!cancelRequested) {
      cycle++;
      const tabs = await collectYouTubeTabs(attempted);
      if (tabs.length === 0) { endReason = "done"; break; }

      const savedBefore = totals.saved;
      const blocked = await processBatch(tabs, cfg, attempted, totals);
      if (cancelRequested) { endReason = "cancelled"; break; }

      if (!blocked) { endReason = "done"; continue; }

      if (!cfg.dripMode) { endReason = "blocked"; break; }

      if (totals.saved === savedBefore) noProgress++; else noProgress = 0;
      if (noProgress >= MAX_NOPROGRESS_CYCLES) { endReason = "stalled"; break; }

      logLine("COOLDOWN " + Math.round(cfg.lockoutMs / 60000) + " min (Drip)");
      await countdown(cfg.lockoutMs, "IP-Cooldown (Drip), dann automatisch weiter");
      if (cancelRequested) { endReason = "cancelled"; break; }
      firstRequestDone = false;
      lastNoTranscript = false;
    }
  } finally {
    setRunning(false);
  }

  let openLeft = 0;
  try { openLeft = (await chrome.tabs.query({})).filter((t) => t.url && isYouTubeVideoUrl(t.url)).length; } catch { /* ignore */ }
  const base = totals.saved + " gespeichert, " + totals.meta + " ohne Transkript, " + totals.failed + " Fehler";
  if (endReason === "cancelled") {
    showSummary("Manuell gestoppt. " + base + ".");
  } else if (endReason === "done") {
    const rest = openLeft > 0 ? " (" + openLeft + " Tab(s) ohne Transkript noch offen)" : "";
    showSummary("Fertig – alle Tabs verarbeitet. " + base + "." + rest);
  } else if (endReason === "blocked") {
    if (cfg.lockoutMs > 0) await setLock(cfg.lockoutMs);
    showSummary("Gestoppt wegen IP-Block. " + base + ". Offene Tabs nach dem Cooldown erneut einsammeln (oder Drip-Modus aktivieren).");
  } else if (endReason === "stalled") {
    if (cfg.lockoutMs > 0) await setLock(cfg.lockoutMs);
    showSummary("Drip gestoppt: IP erholt sich nicht (" + MAX_NOPROGRESS_CYCLES + "x kein Fortschritt). " + base + ".");
  }
  logLine("ENDE " + endReason + " \u2013 " + base + (openLeft ? " \u00b7 " + openLeft + " offen" : ""));
  await refreshVault();
  updateRunEnabled();
}

// ---------- Event-Handler ----------

els.pickVault.addEventListener("click", async () => {
  try {
    vaultHandle = await pickVaultDirectory();
    await refreshVault();
  } catch (e) {
    if (e && e.name === "AbortError") return;
    setVault("Fehler: " + (e.message || e), "err");
  }
});

els.run.addEventListener("click", () => {
  run().catch((e) => { setRunning(false); showSummary("Unerwarteter Fehler: " + (e.message || e)); });
});

els.stop.addEventListener("click", () => {
  if (!running) return;
  cancelRequested = true;
  logLine("STOP (manuell)");
  showSummary("Stoppe nach dem aktuellen Schritt … (" + (currentStep || "laeuft") + ")");
});

for (const el of [els.base, els.jitter, els.unit, els.baseNotx, els.jitterNotx, els.lockout, els.drip, els.closeNotx]) {
  el.addEventListener("change", saveCfg);
}

els.clearLock.addEventListener("click", async () => { await clearLock(); });

els.openWindow.addEventListener("click", async () => {
  await chrome.windows.create({
    url: chrome.runtime.getURL("popup.html?window=1"),
    type: "popup",
    width: 460,
    height: 820,
  });
  window.close();
});

els.rediscover.addEventListener("click", async () => {
  setService("wird gesucht …", "muted");
  baseUrl = await rediscover();
  if (baseUrl) setService("online (" + baseUrl + ")", "ok");
  else setService("nicht gefunden", "err");
  updateRunEnabled();
});

els.forgetVault.addEventListener("click", async () => {
  await clearVaultDirectory();
  vaultHandle = null;
  await refreshVault();
});

els.copyLog.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(getLogText() || "(Log leer)");
    showSummary("Log in die Zwischenablage kopiert.");
  } catch (e) {
    showSummary("Kopieren fehlgeschlagen: " + (e.message || e));
  }
});

els.clearLog.addEventListener("click", async () => {
  await clearLog();
  showSummary("Log geloescht.");
});

// ---------- Init ----------

(async function init() {
  if (IN_WINDOW && els.openWindow) els.openWindow.style.display = "none";
  await initLog();
  await loadCfg();
  await loadLock();
  await Promise.all([refreshService(), refreshVault()]);
})();
