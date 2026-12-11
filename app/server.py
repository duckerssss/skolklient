"""Lokal webbserver för skolklienten. Lyssnar bara på 127.0.0.1."""

from __future__ import annotations

import asyncio
import hashlib
import html
import json
import os
import re
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .browser import DATA_DIR, SessionExpired, UpstreamUnavailable, hub

STATIC = Path(__file__).resolve().parent / "static"
CACHE_FILE = DATA_DIR / "cache.json"


# ---------- cache (för snabbhet och offline-läge) ----------

class Cache:
    """Senaste lyckade svar per anrop. Visas om sessionen gått ut."""

    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}
        self.dirty = False
        self.gen = 0  # ökas vid skrivning; läsningar som startade före sparas inte

    def load(self) -> None:
        try:
            self.items = json.loads(CACHE_FILE.read_text())
        except (OSError, json.JSONDecodeError):
            self.items = {}

    @staticmethod
    def _write(text: str) -> None:
        # Atomiskt och med 0600 från början: temporär fil, sedan os.replace.
        tmp = CACHE_FILE.with_suffix(".json.tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, CACHE_FILE)

    def save(self) -> None:
        if not self.dirty:
            return
        self._write(json.dumps(self.items, ensure_ascii=False))
        self.dirty = False

    async def flush(self) -> None:
        """Spara utan att blockera händelseloopen (anropas periodiskt)."""
        if not self.dirty:
            return
        text = json.dumps(self.items, ensure_ascii=False)
        self.dirty = False
        try:
            await asyncio.to_thread(self._write, text)
        except OSError:
            self.dirty = True

    def get(self, key: str) -> dict[str, Any] | None:
        return self.items.get(key)

    def put(self, key: str, data: Any) -> None:
        self.items[key] = {"at": time.time(), "data": data}
        if len(self.items) > 400:
            for k in sorted(self.items, key=lambda k: self.items[k]["at"])[:100]:
                del self.items[k]
        self.dirty = True

    def mark_stale(self) -> None:
        """Efter skrivning: nästa läsning blir färsk, men datat finns kvar för offline."""
        self.gen += 1
        for v in self.items.values():
            v["at"] = 0
        self.dirty = True

    def clear(self) -> None:
        self.gen += 1
        self.items = {}
        self.dirty = False
        CACHE_FILE.unlink(missing_ok=True)


cache = Cache()
FRESH_SECONDS = 60
SAVE_EVERY_SECONDS = 5


async def _cache_saver() -> None:
    while True:
        await asyncio.sleep(SAVE_EVERY_SECONDS)
        await cache.flush()


@asynccontextmanager
async def lifespan(_: FastAPI):
    cache.load()
    # Nytt konto/ny inloggning: visa aldrig förra sessionens data.
    hub.on_login.append(cache.clear)
    await hub.start()
    saver = asyncio.create_task(_cache_saver())
    yield
    saver.cancel()
    cache.save()
    await hub.stop()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=STATIC), name="static")

ALLOWED_HOSTS = {"127.0.0.1", "localhost"}


@app.middleware("http")
async def local_only(request: Request, call_next):
    # Skydd mot DNS-rebinding och CSRF från andra webbsidor i samma webbläsare.
    host = (request.headers.get("host") or "").rsplit(":", 1)[0]
    if host not in ALLOWED_HOSTS:
        return PlainTextResponse("Fel Host", 403)
    origin = request.headers.get("origin")
    if request.method != "GET" and origin:
        if (urlparse(origin).hostname or "") not in ALLOWED_HOSTS:
            return PlainTextResponse("Fel Origin", 403)
    if request.method != "GET" and request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
        return PlainTextResponse("Fel ursprung", 403)
    # GET mot API:t (t.ex. <img src=.../api/file>) får inte heller komma från andra sajter.
    if request.url.path.startswith("/api/") and request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        return PlainTextResponse("Fel ursprung", 403)
    resp = await call_next(request)
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@app.exception_handler(SessionExpired)
async def _expired(_, __):
    return JSONResponse({"error": "session", "detail": "Inte inloggad eller sessionen har gått ut."}, 401)


@app.exception_handler(UpstreamUnavailable)
async def _unavailable(_, exc: UpstreamUnavailable):
    return JSONResponse({"error": "offline", "detail": f"Hubben går inte att nå: {exc}"}, 503)


@app.exception_handler(RuntimeError)
async def _runtime(_, exc: RuntimeError):
    return JSONResponse({"error": "upstream", "detail": str(exc)}, 502)


@app.get("/")
async def index():
    return FileResponse(STATIC / "index.html")


# ---------- session ----------

@app.get("/api/status")
async def status():
    return {
        "loggedIn": hub.logged_in,
        "hasSession": hub.ctx is not None,
        "expired": hub.expired,
        "login": hub.login_status,
        "loginError": hub.login_error,
        "windowOpen": hub.login_ctx is not None,
        "lastOk": hub.last_ok,
    }


@app.post("/api/login")
async def login():
    await hub.begin_login()
    return await status()


@app.post("/api/login/finish")
async def login_finish():
    try:
        await hub.finish_login(close_window=True)
    except RuntimeError as e:
        raise HTTPException(400, str(e))
    return await status()


@app.post("/api/window/close")
async def window_close():
    await hub.close_login_window()
    return await status()


@app.post("/api/window/hub")
async def window_hub():
    """Öppna originalhubben i ett eget fönster (för funktioner klienten saknar)."""
    await hub.open_hub_window()
    return await status()


@app.post("/api/logout")
async def logout():
    await hub.logout()
    cache.clear()  # annars visas barnets data som "offline" efter utloggning
    return await status()


@app.post("/api/cache/clear")
async def cache_clear():
    cache.clear()
    return {"ok": True}


# ---------- hubb-proxy ----------

# Skrivande anrop som klienten får göra. Allt annat måste vara läsande.
WRITE_ALLOW = {p.lower() for p in (
    "/NotificationApp/NotificationApp/UpdateNotificationState",
    "/NotificationApp/NotificationApp/UpdateAssessmentNotificationState",
    "/Message/message/SendMessage",
    "/Message/message/ViewedMessage",
    "/Message/message/DeleteMessage",
    "/attendance/attendance/registerAttendance",
    "/attendance/attendance/registerSessionAttendance",
    "/attendance/attendance/SaveAbsenceComment",
    "/attendance/attendance/CreateLeaveRequest",
    "/attendance/attendance/DeleteLeaveRequest",
    "/attendance/attendance/SetSecondaryStatus",
    "/Home/meeting/BookMeeting",
    "/Home/meeting/CancelMeeting",
    "/Task/Action/SetStatus",
    "/Task/Action/SetNote",
    "/Task/Action/AddComment",
    "/Task/Action/CompleteMilestone",
)}

READ_RE = re.compile(
    r"^/[A-Za-z0-9]+(/[A-Za-z0-9]+)*/(appData|get[A-Za-z0-9]*|isauthenticated)(/\d+)?/?$",
    re.IGNORECASE,
)


class HubCall(BaseModel):
    path: str
    body: dict[str, Any] | None = None
    form: bool = False
    fresh: bool = False


def _classify(path: str) -> str:
    p = path.split("?", 1)[0]
    if p.lower().rstrip("/") in WRITE_ALLOW:
        return "write"
    if READ_RE.match(p):
        return "read"
    raise HTTPException(403, f"Anropet är inte tillåtet: {p}")


@app.post("/api/hub")
async def hub_call(call: HubCall):
    if not call.path.startswith("/") or call.path.startswith("//"):
        raise HTTPException(400, "Ogiltig sökväg")
    kind = _classify(call.path)
    key = json.dumps([call.path.lower(), call.body, call.form], sort_keys=True, ensure_ascii=False)

    if kind == "read" and not call.fresh:
        hit = cache.get(key)
        if hit and time.time() - hit["at"] < FRESH_SECONDS:
            return {"data": hit["data"], "at": hit["at"], "cached": True}

    gen = cache.gen
    try:
        data = await hub.call("POST", call.path, call.body, call.form)
    except (SessionExpired, UpstreamUnavailable, RuntimeError):
        # Utloggad, nätverksfel eller hubbfel: visa senast kända svar om det finns.
        hit = cache.get(key) if kind == "read" else None
        if hit:
            return {"data": hit["data"], "at": hit["at"], "cached": True, "offline": True}
        raise

    if kind == "read":
        if gen == cache.gen:  # ingen skrivning/utloggning under tiden
            cache.put(key, data)
    else:
        # Skrivning: markera cachen som gammal så att nästa läsning blir färsk.
        cache.mark_stale()
    return {"data": data, "at": time.time(), "cached": False}


@app.get("/api/home")
async def home(fresh: bool = False):
    key = "__home__"
    hit = cache.get(key)
    if hit and not fresh and time.time() - hit["at"] < 600:
        return {"data": hit["data"], "at": hit["at"], "cached": True}
    gen = cache.gen
    try:
        d = await hub.home_data()
    except (SessionExpired, UpstreamUnavailable, RuntimeError):
        if hit:
            return {"data": hit["data"], "at": hit["at"], "cached": True, "offline": True}
        raise
    slim = {k: d.get(k) for k in ("apps", "account", "notificationTypeMap")}
    if gen == cache.gen:
        cache.put(key, slim)
    return {"data": slim, "at": time.time(), "cached": False}


FILE_PREFIXES = ("/resources/", "/assessmentv2/markscheme/", "/task/handin/download", "/calendarv2/")
# Typer som får visas direkt i fliken. Allt annat laddas ned (och sandlådas).
INLINE_TYPES = {
    "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp",
    "application/pdf", "text/plain",
}


def _safe_file_path(path: str) -> bool:
    """Godkänn bara en ren sökväg under FILE_PREFIXES (inga ../, kodade punkter eller \\)."""
    p = path.split("?", 1)[0].split("#", 1)[0]
    low = p.lower()
    if not p.startswith("/") or "//" in p or "\\" in p:
        return False
    if any(x in low for x in ("%2e", "%2f", "%5c", "%00")):
        return False
    dec = unquote(p)
    if "\\" in dec or "//" in dec or "%" in dec or any(seg in (".", "..") for seg in dec.split("/")):
        return False
    return low.startswith(FILE_PREFIXES)


@app.get("/api/file")
async def file_proxy(path: str, download: bool = False):
    """Hämtar filer/bilder från hubben med sessionen (dokument, nyhetsbilder, bilagor)."""
    if not _safe_file_path(path):
        raise HTTPException(403, "Filen är inte tillåten")
    status_, headers, raw, _ = await hub.fetch("GET", path, allow_offhost=True)
    if status_ >= 400:
        raise HTTPException(status_, "Kunde inte hämta filen")
    out = {}
    cd = headers.get("content-disposition")
    ctype = headers.get("content-type", "application/octet-stream")
    base = ctype.split(";", 1)[0].strip().lower()
    if base in INLINE_TYPES:
        if cd:
            out["Content-Disposition"] = cd if download else cd.replace("attachment", "inline")
        if base != "application/pdf":
            # PDF-visaren fungerar inte under sandbox; bilder och text gör det.
            out["Content-Security-Policy"] = "sandbox"
    else:
        # Rendera aldrig främmande HTML/SVG/XML m.m. på vårt origin.
        keep = cd and cd.strip().lower().startswith(("inline", "attachment"))
        out["Content-Disposition"] = cd.replace("inline", "attachment", 1) if keep else "attachment"
        out["Content-Security-Policy"] = "sandbox"
    return Response(raw, media_type=ctype, headers=out)


# ---------- ICS-export ----------

def _ics_escape(s: str) -> str:
    s = (s or "").replace("\r\n", "\n").replace("\r", "\n")
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _strip_html(s: str | None) -> str:
    s = re.sub(r"<br\s*/?>|</p>", "\n", s or "", flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s)).replace("\xa0", " ")
    return re.sub(r"\n{3,}", "\n\n", s).strip()


VTIMEZONE = [
    "BEGIN:VTIMEZONE", "TZID:Europe/Stockholm",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST",
    "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET",
    "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
]


def _fold(line: str) -> str:
    """RFC 5545: rader över 75 oktetter viks."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    parts, cur = [], b""
    for ch in line:
        b = ch.encode("utf-8")
        if len(cur) + len(b) > (75 if not parts else 74):
            parts.append(cur.decode("utf-8"))
            cur = b""
        cur += b
    parts.append(cur.decode("utf-8"))
    return "\r\n ".join(parts)


@app.get("/api/export.ics")
async def export_ics(weeks: int = 8, timetable: bool = True, calendar: bool = True):
    weeks = max(1, min(weeks, 26))
    start = date.today() - timedelta(days=date.today().weekday())
    end = start + timedelta(weeks=weeks)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//skolklient//SV", "CALSCALE:GREGORIAN",
             "X-WR-CALNAME:Skola", "X-WR-TIMEZONE:Europe/Stockholm", *VTIMEZONE]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    def ev(uid: str, title: str, s: str, e: str, all_day: bool, desc: str = "", loc: str = ""):
        lines.append("BEGIN:VEVENT")
        lines.append(f"UID:{hashlib.sha1(uid.encode()).hexdigest()}@skolklient")
        lines.append(f"DTSTAMP:{stamp}")
        if all_day:
            sd = date.fromisoformat(s[:10])
            ed = date.fromisoformat(e[:10]) + timedelta(days=1)
            lines.append(f"DTSTART;VALUE=DATE:{sd:%Y%m%d}")
            lines.append(f"DTEND;VALUE=DATE:{ed:%Y%m%d}")
        else:
            lines.append(f"DTSTART;TZID=Europe/Stockholm:{datetime.fromisoformat(s):%Y%m%dT%H%M%S}")
            lines.append(f"DTEND;TZID=Europe/Stockholm:{datetime.fromisoformat(e):%Y%m%dT%H%M%S}")
        lines.append(f"SUMMARY:{_ics_escape(title)}")
        if desc:
            lines.append(f"DESCRIPTION:{_ics_escape(desc)}")
        if loc:
            lines.append(f"LOCATION:{_ics_escape(loc)}")
        lines.append("END:VEVENT")

    if timetable:
        wk = start
        while wk < end:
            items = await hub.call("POST", "/timetable/timetable/gettimetablelist",
                                   {"UTCOffset": -60, "start": wk.isoformat(),
                                    "end": (wk + timedelta(days=6)).isoformat()}, form=True) or []
            seen: dict[str, int] = {}
            for it in items:
                notes = it.get("notes") or {}
                # Lektioner har inget eget id: bygg UID av start/slut/titel/sal/lärare,
                # plus löpnummer för exakta dubbletter (parallella grupper).
                seed = f"tt-{it['start']}-{it['end']}-{it.get('title')}-{notes.get('roomInfo')}-{notes.get('tutors')}"
                n = seen[seed] = seen.get(seed, 0) + 1
                ev(seed if n == 1 else f"{seed}-{n}", it.get("title") or "Lektion", it["start"], it["end"],
                   bool(it.get("allDay")), notes.get("tutors") or "", notes.get("roomInfo") or "")
            wk += timedelta(weeks=1)
    if calendar:
        items = await hub.call("POST", "/calendarv2/calendarv2/getentries",
                               {"startDate": start.strftime("%Y/%m/%d"), "endDate": end.strftime("%Y/%m/%d")}) or []
        for it in items:
            ev(f"cal-{it['id']}", it.get("title") or "Händelse", it["startDateFull"], it["endDateFull"],
               bool(it.get("isAllDayEvent")), _strip_html(it.get("description") or it.get("text")))
    lines.append("END:VCALENDAR")
    body = "\r\n".join(_fold(x) for x in lines) + "\r\n"
    return Response(body, media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="skola.ics"'})


# ---------- utforskare ----------

@app.get("/api/captures")
async def captures():
    return list(reversed(hub.captures))


@app.delete("/api/captures")
async def clear_captures():
    hub.clear_captures()
    return {"ok": True}
