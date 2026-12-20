# Plan & Ideen-Backlog – YouTube Intake Extension

Stand der Extension: v0.6 (Drip + Jitter, Auto-Close bei „kein Transkript",
Lockout, rate_limited-Erkennung). Erprobt: 10 +/- 4 min ergab 39 Videos in 6,8 h
ohne Block. Diese Datei sammelt geplante, noch NICHT umgesetzte Ideen.

## A. Selektives Transkript-Ueberspringen (Kanal-Blacklist + Musik)

Gemeinsame Mechanik: Fuer bestimmte Videos NUR Metadaten holen, KEIN Transkript,
Notiz speichern, Tab schliessen. Am effizientesten **service-seitig**, damit der
Transkript-Request gar nicht erst passiert (spart Rate-Limit-Budget).

### A1. Kanal-Blacklist
- Konfigurierbare Liste von Kanaelen (Name oder Channel-ID/Handle).
- Fuer Videos dieser Kanaele: Transkript-Abruf ueberspringen.
- Umsetzung service-seitig: in `get_video_info_and_transcript` nach dem yt-dlp-
  `extract_info` `info.get("channel_id")` / `info.get("uploader")` gegen die
  Blacklist pruefen; wenn drin -> Transkript-Schritt auslassen, `status` z.B.
  `metadata_only` + neues Feld `skipped_reason: "blacklist"`.
- Quelle der Blacklist: Datei (`~/.youtube_intake/blacklist.txt`) oder Config.

### A2. Musik-Skip
- yt-dlp liefert im Info-Dict `categories` (z.B. `["Music"]`) und teils
  `track`/`artist`. Wenn Kategorie „Music" -> Transkript ueberspringen.
- Service ergaenzt im Result `category` bzw. `is_music`, ueberspringt Transkript
  analog zur Blacklist (`skipped_reason: "music"`).
- Nutzen: Musikclips landen nicht mit (oft sinnlosen Lyrics-)Transkripten in Ollama;
  Tab wird nach Metadaten-Speicherung geschlossen.

### A3. Extension-Seite
- Neues Feld `skipped_reason` (bzw. `is_music`/`category`) auswerten:
  Badge „SKIP (Musik)" / „SKIP (Blacklist)", Notiz speichern, Tab schliessen,
  als erledigt markieren. Kurz-Abstand wie bei „kein Transkript" verwenden.
- Optional auch reine Client-Variante (falls Service-Aenderung spaeter kommt):
  Extension liest `category` und behandelt Musik wie „kein Transkript".

## B. Service-Robustheit
- `rate_limited`-Patch einspielen (liegt als `service-patch_rate_limited.md` vor):
  yt-dlp-Rate-Limit als 429 `error_code: rate_limited` statt 404; zusaetzlich
  `transcript_error_code` im 200-Result. Extension wertet beides schon aus.
- Optional Webshare-Rotating-Residential-Proxy (`service-patch_webshare_proxy.md`).

## C. Extension-Komfort
- Sicherung „Kurz-Abstand": nach X transkriptlosen am Stueck wieder normalen
  Abstand nehmen (gegen versehentlichen Burst bei Musik-Playlists).
- Optionaler Retry-Durchlauf fuer `transcript_failed`/Timeout (bewusst noch offen).
- Service waehrend langer Lockout-Pausen per /health-Ping wachhalten (Alternative
  zu `--timeout 1440`).
- Fortschritts-/Verlaufsanzeige ueber mehrere Drip-Zyklen (Zaehler je Zyklus).
- Genauere Block-Erkennung erst nach `rate_limited`-Patch voll wirksam.

## D. Distribution / Repo
- Entschieden: Die Extension ist ein eigenes Repo, getrennt vom Service
  (<https://github.com/ddumdi11/youtube-intake-service>). Der fruehere Plan,
  sie als `extension/` ins Service-Repo zu legen, ist verworfen.
- Versionspflege/Changelog in der README der Extension.

## E. Groessere Optionen (nur Notiz)
- „Service schreibt selbst in den Vault": ermoeglicht unbeaufsichtigtes Draining
  ganz ohne offenen Browser (zeitgesteuert). Beruehrt Service + Spec/O4.
- Eigener Endpoint `/process_batch` mit serverseitigem Pacing.
