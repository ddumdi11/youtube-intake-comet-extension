# Service-Patch: `error_code: rate_limited` (main.py)

Ziel: yt-dlp-Rate-Limits nicht mehr als `video_unavailable` (404) verschleiern,
sondern als eigenen `error_code: rate_limited` (HTTP 429) ausliefern. Zusaetzlich
bei Transkript-IP-Blocks ein Feld `transcript_error_code` im 200-Result, damit die
Extension den Block zuverlaessig erkennt (statt per Regex auf den Warntext).

Additiv und nicht-brechend. Vier kleine Aenderungen in `main.py`.

---

## 1) Neue Exception-Klasse (nach `class VideoUnavailableError`)

**Suchen:**
```python
class VideoUnavailableError(Exception):
    """Raised when yt-dlp cannot retrieve the video (private, removed, geo-blocked)."""
```

**Danach einfuegen:**
```python


class RateLimitedError(Exception):
    """Raised when YouTube rate-limits/blocks the current IP (yt-dlp side)."""
```

---

## 2) DownloadError-Handler: Rate-Limit erkennen

**Suchen:**
```python
    except DownloadError as exc:
        raise VideoUnavailableError(
            f"Video nicht verfuegbar (privat, entfernt oder gesperrt): {url}"
        ) from exc
```

**Ersetzen durch:**
```python
    except DownloadError as exc:
        msg = str(exc).lower()
        rate_markers = (
            "rate-limited",
            "try again later",
            "sign in to confirm",
            "too many requests",
            "http error 429",
        )
        if any(m in msg for m in rate_markers):
            raise RateLimitedError(
                f"YouTube hat die Anfragen gedrosselt (Rate-Limit, yt-dlp): {url}"
            ) from exc
        raise VideoUnavailableError(
            f"Video nicht verfuegbar (privat, entfernt oder gesperrt): {url}"
        ) from exc
```

---

## 3) Transkript-Block klassifizieren + Feld im Result

### 3a) Variable initialisieren
**Suchen:**
```python
    transcript_text = ""
    warnings: list[str] = []
```

**Ersetzen durch:**
```python
    transcript_text = ""
    warnings: list[str] = []
    transcript_error_code = ""
```

### 3b) In den beiden except-Bloecken den Code setzen
**Suchen:**
```python
    except (TranscriptsDisabled, NoTranscriptFound, StopIteration) as exc:
        message = f"Kein passendes Transkript gefunden: {exc}"
        logger.warning(message)
        warnings.append(message)
    except Exception as exc:
        message = f"Fehler beim Laden des Transkripts: {exc}"
        logger.warning(message)
        warnings.append(message)
```

**Ersetzen durch:**
```python
    except (TranscriptsDisabled, NoTranscriptFound, StopIteration) as exc:
        message = f"Kein passendes Transkript gefunden: {exc}"
        logger.warning(message)
        warnings.append(message)
        transcript_error_code = "no_transcript"
    except Exception as exc:
        message = f"Fehler beim Laden des Transkripts: {exc}"
        logger.warning(message)
        warnings.append(message)
        low = str(exc).lower()
        if (
            "blocking requests from your ip" in low
            or "your ip has been blocked" in low
            or "too many requests" in low
            or "ipblocked" in low
            or "requestblocked" in low
        ):
            transcript_error_code = "rate_limited"
        else:
            transcript_error_code = "transcript_failed"
```

### 3c) Feld in den Rueckgabe-Dict aufnehmen
**Suchen:**
```python
        "transcript": transcript_text,
        "markdown": markdown_body,
```

**Ersetzen durch:**
```python
        "transcript": transcript_text,
        "transcript_error_code": transcript_error_code,
        "markdown": markdown_body,
```

---

## 4) /process-Handler: 429 fuer RateLimitedError

**Suchen:**
```python
        except VideoUnavailableError as exc:
            return JSONResponse(
                status_code=404, content=error_payload("video_unavailable", str(exc))
            )
        except Exception as exc:
```

**Ersetzen durch:**
```python
        except VideoUnavailableError as exc:
            return JSONResponse(
                status_code=404, content=error_payload("video_unavailable", str(exc))
            )
        except RateLimitedError as exc:
            return JSONResponse(
                status_code=429, content=error_payload("rate_limited", str(exc))
            )
        except Exception as exc:
```

---

## Hinweise

- **Reihenfolge in 4 ist wichtig**: `except RateLimitedError` muss VOR dem
  generischen `except Exception` stehen, sonst faengt dieser ihn ab.
- **Tests**: Falls `tests/test_main.py` das Result-Dict exakt vergleicht, dort
  `transcript_error_code` ergaenzen. Ein neuer Test waere sinnvoll:
  - yt-dlp wirft `DownloadError("... rate-limited ...")` -> Status 429,
    `error_code == "rate_limited"`.
  - transcript-api wirft Exception mit "blocking requests from your IP" ->
    Status 200, `status == "metadata_only"`, `transcript_error_code == "rate_limited"`.
- **Extension v0.4** wertet beides bereits aus (`error_code: rate_limited` aus 429
  und `transcript_error_code` aus dem 200-Result) -> stoppt den Lauf und setzt den
  Lockout. Bis der Patch drin ist, erkennt die Extension den Transkript-Block weiter
  heuristisch ueber den Warntext.
- Empfehlung: auf einem Feature-Branch einspielen (CodeRabbit-Review wie gehabt).
