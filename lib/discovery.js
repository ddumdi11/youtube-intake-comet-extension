// Service-Discovery fuer den lokalen youtube-intake-service.
//
// Hintergrund: Der Service schreibt host/port/base_url nach
// ~/.youtube_intake/service.info . Eine Browser-Extension darf diese Datei
// aber NICHT lesen (kein freier Dateisystemzugriff). Deshalb proben wir den
// dokumentierten Port-Bereich ueber den /health-Endpoint und cachen die
// gefundene base_url in chrome.storage.local.

import { sleep } from "./util.js";

const PORT_MIN = 51283;
const PORT_MAX = 51300;
const HOSTS = ["127.0.0.1", "localhost"];
const CACHE_KEY = "intake_base_url";
const HEALTH_TIMEOUT_MS = 1200;

/** Liest die zuletzt funktionierende base_url aus dem Cache. */
async function getCachedBaseUrl() {
  try {
    const obj = await chrome.storage.local.get(CACHE_KEY);
    return obj[CACHE_KEY] || null;
  } catch {
    return null;
  }
}

async function setCachedBaseUrl(baseUrl) {
  try {
    await chrome.storage.local.set({ [CACHE_KEY]: baseUrl });
  } catch {
    // ignorieren
  }
}

/** Ruft /health auf einer base_url mit Timeout auf. true = gesund. */
async function checkHealth(baseUrl) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(baseUrl + "/health", {
      signal: ctrl.signal,
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Findet die aktive base_url des Services.
 * Strategie: erst Cache pruefen, dann alle Host/Port-Kombinationen proben.
 * @returns {Promise<string|null>} z.B. "http://127.0.0.1:51283" oder null
 */
export async function discoverBaseUrl() {
  // 1) Cache zuerst
  const cached = await getCachedBaseUrl();
  if (cached && (await checkHealth(cached))) {
    return cached;
  }

  // 2) Port-Bereich proben
  for (const host of HOSTS) {
    for (let port = PORT_MIN; port <= PORT_MAX; port++) {
      const baseUrl = `http://${host}:${port}`;
      if (await checkHealth(baseUrl)) {
        await setCachedBaseUrl(baseUrl);
        return baseUrl;
      }
    }
  }

  // 3) nichts gefunden -> Cache invalidieren
  await setCachedBaseUrl(null);
  return null;
}

/** Erzwingt eine Neu-Suche (ignoriert Cache). Bei Bedarf aus der UI aufrufbar. */
export async function rediscover() {
  await setCachedBaseUrl(null);
  await sleep(0);
  return discoverBaseUrl();
}
