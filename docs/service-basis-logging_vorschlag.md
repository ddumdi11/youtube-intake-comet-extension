# Service: Immer-an Basis-Logging (Vorschlag)

Ziel: Ohne manuelles `> service.log 2>&1` und ohne extra „Logging-Modus" sofort die
wichtigsten Punkte pro Lauf pruefen koennen. Zwei Bausteine, beide additiv.

Hinweis: Der Service ist inzwischen paketiert (`youtube_intake_server`,
`youtube_intake_core`). Die Snippets unten sind als Vorlage gedacht; genaue
Platzierung an die aktuellen Module anpassen (am besten beim Repo-/Somas-Termin).

## 1) Rotierende Log-Datei – immer an

Statt nur auf die Konsole zu schreiben (und nur bei Umleitung zu persistieren),
schreibt der Service zusaetzlich in eine rotierende Datei neben `service.info`:
`~/.youtube_intake/intake.log`. So ist der Log IMMER da, egal wie gestartet.

Beim Logging-Setup (dort, wo `logging.basicConfig(...)` bzw. die Handler
konfiguriert werden):

```python
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path

LOG_PATH = Path.home() / ".youtube_intake" / "intake.log"

def setup_logging(level=logging.INFO):
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")

    console = logging.StreamHandler()
    console.setFormatter(fmt)

    file_handler = RotatingFileHandler(
        LOG_PATH, maxBytes=2_000_000, backupCount=5, encoding="utf-8"
    )
    file_handler.setFormatter(fmt)

    root = logging.getLogger()
    root.setLevel(level)
    root.handlers[:] = [console, file_handler]
```

`setup_logging()` beim Start aufrufen (statt/zusaetzlich zu `basicConfig`).
Ergebnis: bis zu ~10 MB rollierende Historie, ganz ohne Umleitung.

## 2) Eine strukturierte Zeile pro /process – sofort auswertbar

Eine kompakte, grep-bare INFO-Zeile je Abruf mit den Kernfeldern. In der
`/process`-Verarbeitung (dort, wo heute `get_video_info_and_transcript` gerufen
und das Ergebnis zurueckgegeben wird):

```python
import time

start = time.monotonic()
result = await asyncio.to_thread(get_video_info_and_transcript, url, language)
dur = time.monotonic() - start

vid = result.get("video_id") or extract_video_id(url) or "?"
status = result.get("status", "?")
reason = result.get("transcript_error_code", "") or ""
tx_len = len(result.get("transcript", "") or "")
logger.info(
    "process vid=%s status=%s reason=%s tx_len=%d dur=%.2fs",
    vid, status, reason, tx_len, dur,
)
```

Beispielzeilen:
```
... process vid=Pw0F3PncIWY status=complete reason= tx_len=18422 dur=3.21s
... process vid=eREerNoFUiM status=metadata_only reason=no_transcript tx_len=0 dur=2.7s
```

Damit sofort beantwortbar, ohne Wiederholungslauf:
- Wie viele complete / metadata_only / error?  -> `grep "status=complete" | wc -l` etc.
- Welche Videos ohne Transkript und warum?     -> `grep "reason=no_transcript"`
- Gab es einen Block?                            -> `grep "reason=rate_limited"`
- Ausreisser bei der Dauer?                      -> nach `dur=` sortieren.

## 3) Optional: kleine Lauf-Zusammenfassung

Ein Zaehler im Prozess (complete/meta/error) und beim Shutdown eine Summenzeile
`INFO run summary: complete=68 metadata_only=6 error=0` — praktisch fuers schnelle
Morgen-Fazit. (Setzt einen kleinen In-Memory-Zaehler voraus; nur wenn gewuenscht.)

## Abstimmung
Auch das teilt sich mit dem Somas-Prompt-Generator (gleiche Extraktions-Bibliothek).
Ein gemeinsames Log-Format (Feldnamen) waere sinnvoll, damit beide Teams dieselben
Auswertungen nutzen koennen.
