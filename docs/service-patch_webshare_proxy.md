# Service-Patch (optional): Rotating-Residential-Proxy via Webshare

Ziel: Den Transkript-Abruf (`youtube-transcript-api`) optional ueber einen
**Rotating Residential**-Proxy von Webshare leiten, um IP-Blocks zu umgehen.
yt-dlp (Metadaten) bleibt erstmal direkt -> haelt das Datenvolumen klein.
Aktivierung rein ueber Umgebungsvariablen; ohne gesetzte Variablen aendert sich
nichts (laeuft direkt wie bisher).

> WICHTIG (laut Lib-Doku): Bei Webshare das **„Residential" (Rotating)**-Paket
> kaufen – NICHT „Proxy Server" (Datacenter) und NICHT „Static Residential".
> Einstieg 1 GB = $3,50/Monat; bei ~0,2-1 MB pro Video reicht das fuer
> ~1.000-2.000 Transkripte/Monat.

## Voraussetzung

`youtube-transcript-api` in einer Version, die `proxy_config` unterstuetzt
(aktuelle Versionen tun das). Ggf. aktualisieren:
```
pip install -U youtube-transcript-api
```

## 1) Import + Helper (oben in main.py, bei den anderen Imports/Funktionen)

**Bei den Imports ergaenzen:**
```python
import os
try:
    from youtube_transcript_api.proxies import WebshareProxyConfig
except Exception:  # aeltere Lib-Version ohne Proxy-Support
    WebshareProxyConfig = None
```

**Helper-Funktion hinzufuegen (z.B. direkt vor `get_video_info_and_transcript`):**
```python
def _build_transcript_api() -> "YouTubeTranscriptApi":
    """Baut den Transcript-Client, optional mit Webshare-Rotating-Residential-Proxy.

    Aktivierung via Env: WEBSHARE_PROXY_USERNAME + WEBSHARE_PROXY_PASSWORD.
    Optional WEBSHARE_PROXY_LOCATIONS (z.B. "de,us") zur Laenderfilterung.
    """
    user = os.environ.get("WEBSHARE_PROXY_USERNAME")
    pw = os.environ.get("WEBSHARE_PROXY_PASSWORD")
    if user and pw and WebshareProxyConfig is not None:
        locations = os.environ.get("WEBSHARE_PROXY_LOCATIONS", "").strip()
        kwargs = {"proxy_username": user, "proxy_password": pw}
        if locations:
            kwargs["filter_ip_locations"] = [c.strip() for c in locations.split(",") if c.strip()]
        return YouTubeTranscriptApi(proxy_config=WebshareProxyConfig(**kwargs))
    return YouTubeTranscriptApi()
```

## 2) Transkript-Abruf den Helper nutzen lassen

**Suchen** (in `get_video_info_and_transcript`):
```python
        try:
            transcript_list = YouTubeTranscriptApi().list(video_id)
        except AttributeError:
            transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
```

**Ersetzen durch:**
```python
        transcript_list = _build_transcript_api().list(video_id)
```

(Der `AttributeError`-Fallback auf die alte `list_transcripts`-Klassenmethode
entfaellt, weil der Proxy zwingend die Instanz-API braucht und aktuelle Versionen
`list()` haben.)

## 3) Nutzung

PowerShell (einmalig fuer die Session):
```
$env:WEBSHARE_PROXY_USERNAME = "dein-proxy-username"
$env:WEBSHARE_PROXY_PASSWORD = "dein-proxy-passwort"
# optional:
$env:WEBSHARE_PROXY_LOCATIONS = "de"
python main.py --timeout 1440
```

Username/Passwort stehen in den Webshare **Proxy Settings** (nicht das Konto-Login).

## Hinweise

- Ohne gesetzte Env-Vars laeuft alles unveraendert direkt (kein Proxy).
- Nur die transcript-api geht ueber den Proxy; yt-dlp-Metadaten weiter direkt.
  Falls auch yt-dlp blockt, koennte man yt-dlp spaeter ebenfalls ueber den Proxy
  leiten (ydl_opts `"proxy": "http://user:pass@host:port"`) – erhoeht aber das
  Datenvolumen. Erst messen, ob noetig.
- Proxy ist KEINE Garantie gegen Blocks, aber rotierende Residential-IPs sind die
  zuverlaessigste Option (so auch die Lib-Doku).
- ToS-Hinweis: Transkript-Scraping ueber Proxys ist ein YouTube-ToS-Graubereich.
  Fuer privaten Eigenbedarf ueberschaubar, aber bewusst einsetzen.
- Auf Feature-Branch einspielen (CodeRabbit). Secrets NICHT committen – nur Env-Vars.
