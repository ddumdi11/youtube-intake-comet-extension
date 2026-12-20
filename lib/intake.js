// HTTP-Client fuer den youtube-intake-service.

const PROCESS_TIMEOUT_MS = 120000; // Transkripte koennen dauern

/**
 * Ruft GET /process?url=... auf und liefert das geparste JSON.
 * Erwartete Felder: title, channel, duration, url, thumbnail_url_maxres,
 * transcript, markdown, status (complete|metadata_only), error_code.
 *
 * @param {string} baseUrl  z.B. "http://127.0.0.1:51283"
 * @param {string} videoUrl die YouTube-URL
 * @returns {Promise<object>} das Service-JSON
 * @throws {Error} bei Netzwerk-/HTTP-Fehlern
 */
export async function processUrl(baseUrl, videoUrl) {
  const endpoint = baseUrl + "/process?url=" + encodeURIComponent(videoUrl);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), PROCESS_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, { signal: ctrl.signal, cache: "no-store" });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const code = data && data.error_code ? data.error_code : "http_" + res.status;
      const err = new Error("Service-Fehler (" + res.status + "): " + code);
      err.errorCode = code;
      err.httpStatus = res.status;
      err.data = data;
      throw err;
    }
    if (!data) {
      throw new Error("Service lieferte kein gueltiges JSON.");
    }
    return data;
  } catch (e) {
    if (e.name === "AbortError") {
      const err = new Error("Zeitueberschreitung beim Service (/process).");
      err.errorCode = "timeout";
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(t);
  }
}
