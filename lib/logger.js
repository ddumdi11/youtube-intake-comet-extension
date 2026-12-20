// Immer-an Basis-Logging: kleiner Ringpuffer, persistiert in chrome.storage.local,
// ueberlebt das Schliessen/Einklappen des Fensters. Kein An/Aus noetig.

const LOG_KEY = "run_log";
const LOG_MAX = 500;

let buffer = [];

function ts() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

/** Laedt den bestehenden Log-Puffer beim Start. */
export async function initLog() {
  try {
    const o = await chrome.storage.local.get(LOG_KEY);
    if (Array.isArray(o[LOG_KEY])) buffer = o[LOG_KEY];
  } catch { /* ignore */ }
}

/** Haengt eine Zeile an (mit Zeitstempel) und persistiert. */
export function logLine(msg) {
  buffer.push(ts() + "  " + msg);
  if (buffer.length > LOG_MAX) buffer = buffer.slice(-LOG_MAX);
  try { chrome.storage.local.set({ [LOG_KEY]: buffer }); } catch { /* ignore */ }
}

export function getLogText() {
  return buffer.join("\n");
}

export async function clearLog() {
  buffer = [];
  try { await chrome.storage.local.remove(LOG_KEY); } catch { /* ignore */ }
}
