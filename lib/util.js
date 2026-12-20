// Kleine Hilfsfunktionen ohne Abhaengigkeiten.

export function extractVideoId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      return u.pathname.slice(1).split("/")[0] || null;
    }
    if (host.endsWith("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v) return v;
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
      if (m) return m[1];
    }
  } catch {
    // ungueltige URL
  }
  return null;
}

export function isYouTubeVideoUrl(url) {
  return extractVideoId(url) !== null;
}

export function sanitizeFilename(name, maxLen = 120) {
  const ctrl = new RegExp("[\\u0000-\\u001f]", "g");
  let s = (name || "untitled")
    .replace(ctrl, " ")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  return s || "untitled";
}

export function buildFilename(title, videoId) {
  const base = sanitizeFilename(title);
  const id = videoId ? "_" + videoId : "";
  return base + id + ".md";
}

export function canonicalWatchUrl(url) {
  const id = extractVideoId(url);
  return id ? "https://www.youtube.com/watch?v=" + id : url;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
