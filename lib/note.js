// Baut den finalen Notiz-Inhalt: YAML-Frontmatter + das vom Service gelieferte
// Markdown. Bei metadata_only wird ein Hinweis-Callout mit dem Service-Grund
// (warnings) vorangestellt.

import { extractVideoId } from "./util.js";

function yamlEscape(value) {
  if (value === null || value === undefined) return '""';
  const s = String(value).replace(/"/g, '\\"');
  return '"' + s + '"';
}

/** Fasst das warnings-Array des Service zu einer Zeile zusammen. */
export function summarizeWarnings(warnings) {
  if (!Array.isArray(warnings) || warnings.length === 0) return "";
  return warnings.map((w) => String(w)).join(" | ");
}

/**
 * Grobe Klassifizierung des warnings-Texts:
 * "ratelimit" (Drosselung/IP-Block), "none" (echt kein Transkript), "other".
 */
export function classifyWarning(warnings) {
  const text = summarizeWarnings(warnings).toLowerCase();
  if (!text) return "";
  if (/kein passendes transkript|notranscript|disabled|transcriptsdisabled/.test(text)) return "none";
  if (/too many|rate.?limit|429|blocked|throttl|requestblocked|ipblocked/.test(text)) return "ratelimit";
  return "other";
}

/**
 * @param {object} data Service-JSON (title, channel, duration, url, status, markdown, warnings, ...)
 * @returns {string} kompletter Datei-Inhalt
 */
export function buildNoteContent(data) {
  const videoId = extractVideoId(data.url || "") || "";
  const captured = new Date().toISOString();
  const status = data.status || "unknown";
  const warnText = summarizeWarnings(data.warnings);

  const fm = [
    "---",
    "title: " + yamlEscape(data.title || "Unbenannt"),
    "channel: " + yamlEscape(data.channel || ""),
    "video_id: " + yamlEscape(videoId),
    "source: " + yamlEscape(data.url || ""),
    "duration_seconds: " + (Number.isFinite(data.duration) ? data.duration : 0),
    "status: " + yamlEscape(status),
    "captured: " + yamlEscape(captured),
    "tags: [youtube, intake]",
    "---",
    "",
  ].join("\n");

  let body = data.markdown || "";

  if (status === "metadata_only") {
    const kind = classifyWarning(data.warnings);
    const hint =
      kind === "ratelimit"
        ? "Wahrscheinlich Drosselung/IP-Block durch zu viele Anfragen – spaeter erneut einsammeln."
        : kind === "none"
        ? "Fuer dieses Video ist (noch) kein Transkript verfuegbar."
        : "Transkript konnte nicht geladen werden.";
    const reasonLine = warnText ? "\n> Grund: " + warnText : "";
    body =
      "> [!warning] Kein Transkript verfuegbar\n" +
      "> " + hint + reasonLine + "\n\n" +
      body;
  }

  return fm + body + "\n";
}
