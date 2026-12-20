# YouTube Intake → Obsidian (Comet/Chromium MV3-Extension)

Sammelt alle offenen YouTube-Tabs ein, schickt jede URL an den lokalen
`youtube-intake-service`, speichert das zurückgegebene Markdown als Notiz im
Obsidian-Vault und schließt erfolgreich verarbeitete Tabs.

**Benötigt den Service:** <https://github.com/ddumdi11/youtube-intake-service>
(lokaler FastAPI-Dienst auf `127.0.0.1`). Die Extension ist ein reiner
HTTP-Client und bewusst ein eigenes Repo; ohne laufenden Service tut sie nichts.

Lizenz: [MIT](LICENSE) · Stand: v0.8.0 · Service-seitige Vorschläge und Patches,
auf die unten verwiesen wird, liegen in [`docs/`](docs/).

## Funktionsweise

1. **Service-Discovery** – Die Extension kann `~/.youtube_intake/service.info`
   nicht lesen (Browser-Extensions haben keinen freien Dateisystemzugriff).
   Stattdessen probt sie den dokumentierten Port-Bereich **51283–51300** auf
   `127.0.0.1`/`localhost` über `GET /health` und cached die gefundene
   `base_url` in `chrome.storage.local`.
2. **Tabs einsammeln** – Alle offenen Tabs, die ein einzelnes YouTube-Video
   sind (`watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`), werden
   gesammelt (über alle Fenster).
3. **Verarbeiten** – Pro Tab `GET /process?url=...`. Antwort-Felder:
   `title, channel, duration, url, thumbnail_url_maxres, transcript, markdown,
   status, error_code`.
4. **Speichern** – Notiz = YAML-Frontmatter + Service-`markdown`. Dateiname:
   `Titel_VideoID.md` (Sonderzeichen bereinigt).
5. **Tab-Verhalten** (gewählte Regel):
   - `status = complete` → speichern **und Tab schließen**
   - `status = metadata_only` → speichern, **Tab bleibt offen** (Hinweis-Callout
     in der Notiz: kein Transkript)
   - Fehler (`invalid_url`, `video_unavailable`, `processing_failed`, Timeout,
     HTTP ≥ 400) → **nicht speichern, Tab bleibt offen**

## Immer-an Basis-Logging (v0.8)

- **Persistenter Log** (`lib/logger.js`): Ringpuffer der letzten ~500 Ereignisse in
  `chrome.storage.local` – ueberlebt das Schliessen/Einklappen des Fensters, immer an.
  Loggt Lauf-Start (mit Einstellungen), jedes Ergebnis (OK / KEINTX / META / BLOCK /
  FEHL mit Video-ID), Cooldowns, Stop und Abschluss.
- **Footer-Buttons** „Log kopieren" (in die Zwischenablage) und „Log loeschen".
  So sind die wichtigsten Punkte sofort pruefbar, ohne einen Lauf mit extra
  eingeschaltetem Logging zu wiederholen.

Service-seitig gibt es eine passende Vorlage (`service-basis-logging_vorschlag.md`):
rotierende Datei `~/.youtube_intake/intake.log` + eine strukturierte Zeile je /process.

## Bugfix & UX (v0.7)

- **Fix: „Stoppen"-Button blieb nach Lauf-Ende sichtbar/klickbar.** Ursache: in
  styles.css fehlte die Regel `.btn.hidden` (nur `.summary/.lock-banner/.link-btn`
  hatten sie). Dadurch griff das Verstecken der Buttons nicht. Jetzt verschwindet
  „Stoppen" nach Abschluss korrekt.
- **Ehrlichere Fortschritts-Info:** vor jedem Abruf zeigt die Zusammenfassung
  „Verarbeite: <Titel>". Beim „Stoppen" wird der aktuelle Schritt genannt
  („Stoppe … (Verarbeite: …)") statt nur Text ohne Zeit. Eine echte Restzeit gibt
  es bewusst nicht (bei Ladezeiten nicht seriös schaetzbar) – der Kontext ist ehrlicher.
- **Abschluss-Meldung:** „Fertig – alle Tabs verarbeitet" nennt jetzt, wie viele
  Tabs bewusst offen bleiben (transkriptlos/-fehlgeschlagen), z.B. „(1 Tab ohne
  Transkript noch offen)". Diese Tabs bleiben absichtlich offen (Retry-Kandidaten),
  werden aber nicht mehr als verwirrender „Rest" wahrgenommen.

Nachtlauf 20./21.07.: 68 gespeichert, 6 ohne Transkript, 0 Fehler, kein Block.

## Auto-Close & Kurz-Abstand bei „kein Transkript“ (v0.6)

- **Tabs ohne Transkript schliessen** (Checkbox, Default an): Videos, die definitiv
  kein Transkript haben (Untertitel deaktiviert / keins vorhanden – erkannt via
  `transcript_error_code: no_transcript` bzw. warnings-Klasse „none“), werden als
  Metadaten-Notiz gespeichert UND der Tab wird geschlossen. So sammeln sich die
  transkriptlosen Tabs nicht mehr ueber die Naechte an. (Block bleibt offen;
  unklare Transkript-Fehler bleiben ebenfalls offen.)
- **Abstand (kein Transkript)**: eigener, kuerzerer Abstand (Basis &plusmn; Jitter,
  gleiche Einheit) nach genau diesen Faellen – da sie selten und kaum geclustert
  auftreten, muss danach nicht so lange gewartet werden. Default 2 &plusmn; 1 Min.

Erprobte Nacht-Defaults (Lauf 28./29.06.: 39 Videos, kein Block): Abstand 10 &plusmn; 4 Min.,
Abstand kein Transkript 2 &plusmn; 1, Lockout 3 h, Drip an.

## Drip-Modus & Jitter-Intervalle (v0.5)

- **Abstand/Video als Basis &plusmn; Jitter** (Einheit Sek. oder Min.): der Abstand
  zwischen zwei Anfragen wird pro Video zufaellig im Bereich [Basis-Jitter,
  Basis+Jitter] gewuerfelt (gleichverteilt). Z.B. 10 Min. &plusmn; 4 -> 6-14 min.
  Wirkt weniger maschinell und imitiert das bewaehrte interaktive Tempo. (Loest die
  fixen Pause/Chunk-Felder von v0.3/0.4 ab.)
- **Drip-Modus** (Checkbox): Laeuft ein Block auf, wartet die Extension den Lockout
  ab (Live-Countdown) und macht danach **automatisch** weiter – fuers
  unbeaufsichtigte naechtliche Draining. Fenster muss offen bleiben
  („Im Fenster oeffnen“). Ohne Drip-Modus: bei Block stoppen + Lockout (wie v0.4).
- **Stoppen-Button**: bricht einen laufenden (auch Drip-) Lauf sauber ab.
- **Konvergenz**: Bereits endgueltig bearbeitete Videos (complete = Tab zu;
  echt-kein-Transkript; harte Fehler) werden via Video-ID gemerkt und in spaeteren
  Drip-Zyklen uebersprungen – nur geblockte Tabs werden erneut versucht. Sicherung:
  nach 3 Zyklen ohne Fortschritt bricht der Drip ab (IP erholt sich nicht).

Empfehlung Nacht: Drip an, Abstand z.B. 10 Min. &plusmn; 4, „Im Fenster oeffnen“,
laufen lassen. Bei ~6-14 min Abstand werden ~5-6 Videos/Stunde geholt – das bleibt
realistisch unter der Schwelle, sodass der Block oft gar nicht erst auftritt.

## Lockout & rate_limited-Erkennung (v0.4)

- **IP-Cooldown-Lockout**: Nach einem erkannten Block sperrt die Extension den
  „Tabs einsammeln“-Button fuer „Lockout n. Block“ Stunden (Default 3) und zeigt
  ein Banner mit Endzeit. Verhindert, dass man die bereits gesperrte IP durch
  weitere Versuche noch tiefer reinreitet. Manuell aufhebbar via „Sperre aufheben“.
  (Beobachtung: der Transkript-IP-Block hielt real >1,5 h, deutlich laenger als
  yt-dlps „up to an hour“.)
- **rate_limited-Erkennung**: Erkennt einen Block jetzt ueber (a) HTTP 429 mit
  `error_code: rate_limited`, (b) `transcript_error_code: rate_limited` im
  200-Result und (c) heuristisch ueber das warnings-Feld. (a)/(b) liefert der
  Service erst nach Einspielen von `service-patch_rate_limited.md`.

## Adaptive Drosselung (v0.3)

Realbefund aus einem Lauf: **beide** YouTube-Pfade werden gedrosselt – yt-dlp
(„rate-limited … for up to an hour") UND `youtube-transcript-api` (IP-Block).
Erholzeit ~1 Stunde, sichere Menge grob ~20 Videos / 10 min. Daraus folgt:
praeventiv langsam fahren und bei hartem Block sauber stoppen (kein Warten).

- **Pause/Video** (Default 5000 ms), **Chunk-Groesse** (15) + **Chunk-Pause**
  (60 s): halten die Anfragerate niedrig, um den Block moeglichst zu vermeiden.
  Alle Werte als Popup-Felder, in chrome.storage gemerkt.
- **Stopp bei IP-Block** (Default an): erkennt das Rate-Limit-Warning der
  transcript-api und beendet den Lauf sofort (Meldung „~1 Std gesperrt“).
  Offene Tabs bleiben offen -> spaeter erneut „Tabs einsammeln“ (Selbstheilung).
- **URL-Normalisierung**: Radio/Mix/Playlist-URLs (`&list=RD…&start_radio=1`)
  werden auf die reine `watch?v=ID` reduziert, bevor sie an den Service gehen.

Offener Service-seitiger Schritt: yt-dlp-Rate-Limit kommt aktuell als
`video_unavailable` (404) an, nicht unterscheidbar von echt-weg. Damit die
Extension auch darauf reagieren kann, sollte der Service den Rate-Limit-Text im
DownloadError erkennen und `error_code: rate_limited` liefern.

## Drosselung, warnings & Pop-out (v0.2)

- **Pause zwischen Videos** (Feld im Popup, Default 3000 ms): YouTube drosselt/blockt
  die IP, wenn `youtube-transcript-api` viele Videos in kurzer Folge abfragt. Die
  Pause reduziert das. Bei sehr grossen Batches trotzdem moeglich, dass einige als
  `metadata_only` zurueckkommen – diese Tabs bleiben offen; einfach spaeter erneut
  „Tabs einsammeln" (Selbstheilung: erfolgreiche werden ueberschrieben + geschlossen).
- **warnings sichtbar**: Der Service liefert ein `warnings`-Feld. Im Ergebnis steht
  jetzt der Grund (`moeglw. Rate-Limit` vs. `echt kein Transkript`), und bei
  metadata_only landet der Grund auch im Warn-Callout der Notiz.
- **Im Fenster oeffnen**: Oeffnet die UI als eigenstaendiges Fenster, das beim
  Wegklicken NICHT abbricht – wichtig fuer grosse Laeufe. (Der Toolbar-Popup bricht
  beim Schliessen ab, da die Verarbeitung in seinem JS-Kontext laeuft.)

## Vault-Anbindung (File System Access API)

Beim ersten Mal **„Vault-Ordner wählen“** klicken und den Vault-Ordner
auswählen. Das `FileSystemDirectoryHandle` wird in IndexedDB persistiert. Nach
einem Browser-Neustart kann eine erneute Freigabe nötig sein – dann fragt die
Extension beim nächsten Lauf einmal per Dialog nach (Schreibrechte).

> Hinweis: Die File System Access API funktioniert nur im Popup-Kontext mit
> User-Geste, nicht im Service-Worker. Deshalb läuft die gesamte Logik im Popup –
> das Popup muss während des Laufs geöffnet bleiben.

## Installation (Entwicklermodus)

1. Voraussetzung: `youtube-intake-service` läuft lokal (`/health` antwortet).
2. Im Browser `chrome://extensions` (bzw. Comets Extensions-Seite) öffnen.
3. **Entwicklermodus** aktivieren.
4. **„Entpackte Erweiterung laden“** → diesen Ordner
   (`youtube-intake-comet-extension`) auswählen.
5. Extension-Icon anklicken → **Vault-Ordner wählen** → **Tabs einsammeln**.

## Berechtigungen (manifest.json)

- `tabs` – Tab-URLs lesen und verarbeitete Tabs schließen.
- `storage` – gefundene Service-`base_url` cachen.
- `host_permissions`: `http://127.0.0.1/*`, `http://localhost/*` (Service) und
  `*://*.youtube.com/*` (Tab-Zuordnung).

## Dateistruktur

```
youtube-intake-comet-extension/
├── manifest.json
├── popup.html / popup.js / styles.css
├── lib/
│   ├── discovery.js   # Port-Probing /health, base_url-Cache
│   ├── intake.js      # GET /process Client
│   ├── vault.js       # File System Access API + IndexedDB-Handle
│   ├── note.js        # Frontmatter + Markdown
│   ├── logger.js      # persistenter Log (Ringpuffer in chrome.storage.local)
│   └── util.js        # VideoID, Dateinamen, Helpers
├── icons/
├── docs/              # Vorschlaege/Patches fuer den Service
├── PLAN.md            # Ideen-Backlog
└── LICENSE
```

## Bekannte Grenzen / TODO

- Popup muss offen bleiben (FS-API-Beschränkung). Für Hintergrundläufe wäre ein
  anderer Speicherweg (Obsidian-URI oder Service-seitiges Schreiben) nötig.
- Keine Duplikat-Erkennung über Frontmatter; gleicher `Titel_VideoID.md` wird
  überschrieben (gewünscht, da VideoID eindeutig).
- Sehr lange Transkripte sind unkritisch (Datei-Schreiben, keine URL-Länge).
