"""Webbläsarhantering: inloggning via riktig Chromium, sessionslagring och anrop mot hubben.

Inloggningen (Stockholm stad / BankID) görs av användaren själv i ett synligt
Chromium-fönster. Vi sparar bara cookies (storage state) lokalt, aldrig lösenord.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

from playwright.async_api import (
    Browser,
    BrowserContext,
    Page,
    Playwright,
    Response,
    async_playwright,
)
from playwright.async_api import Error as PlaywrightError

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STATE_FILE = DATA_DIR / "state.json"
CAPTURE_FILE = DATA_DIR / "capture.jsonl"

HUB = "https://hub.infomentor.se"
START_URL = HUB + "/"
LOGIN_HINTS = ("login", "authentication/authentication/login", "saml", "idp", "signin")
# Värdnamn utanför hubben som betyder inloggningssida (IdP/BankID), inte en fil-CDN.
LOGIN_HOST_HINTS = ("login", "idp", "sso", "saml", "auth", "bankid", "grandid", "signin")
KEEPALIVE_SECONDS = 8 * 60
OLD_CTX_GRACE_SECONDS = 30


class SessionExpired(Exception):
    pass


class UpstreamUnavailable(Exception):
    """Hubben gick inte att nå (nätverk, DNS, timeout, stängd webbläsare)."""


class LoginIncomplete(RuntimeError):
    """Inloggningsfönstret visar ännu inte hubben."""


def _chromium_path() -> str | None:
    env = os.environ.get("SKOLKLIENT_CHROMIUM")
    if env:
        return env
    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable"):
        p = shutil.which(name)
        if p:
            return p
    return None  # Playwrights egen Chromium (kräver `playwright install chromium`)


def _looks_logged_in(url: str) -> bool:
    u = urlparse(url)
    if u.hostname != "hub.infomentor.se":
        return False
    path = u.path.lower()
    return not any(h in path for h in LOGIN_HINTS)


def _is_login_url(url: str) -> bool:
    """Sann om url är en inloggnings-/IdP-sida (på eller utanför hubben)."""
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if any(h in u.path.lower() for h in LOGIN_HINTS):
        return True
    return host != "hub.infomentor.se" and any(h in host for h in LOGIN_HOST_HINTS)


class Hub:
    def __init__(self) -> None:
        self.pw: Playwright | None = None
        self.headless: Browser | None = None
        self.ctx: BrowserContext | None = None  # headless, för API-anrop
        self.login_browser: Browser | None = None
        self.login_ctx: BrowserContext | None = None
        self.login_page: Page | None = None
        self.login_status = "idle"  # idle | waiting | done | error
        self.login_error: str | None = None
        self.captures: list[dict[str, Any]] = []
        self.sem = asyncio.Semaphore(4)
        self.expired = False
        self.last_ok: float | None = None
        self._keepalive_task: asyncio.Task | None = None
        self._login_lock = asyncio.Lock()
        self._headless_lock = asyncio.Lock()
        self._login_gen = 0  # ökas vid varje ny/stängd inloggning; gamla vakter avslutas
        self._watch_task: asyncio.Task | None = None
        self._bg: set[asyncio.Task] = set()
        self.on_login: list[Callable[[], None]] = []  # anropas efter lyckad inloggning

    # ---------- livscykel ----------

    async def start(self) -> None:
        DATA_DIR.mkdir(exist_ok=True)
        os.chmod(DATA_DIR, 0o700)
        self.pw = await async_playwright().start()
        if CAPTURE_FILE.exists():
            for line in CAPTURE_FILE.read_text().splitlines()[-300:]:
                try:
                    self.captures.append(json.loads(line))
                except json.JSONDecodeError:
                    pass
        if STATE_FILE.exists():
            await self._open_headless()
        self._keepalive_task = asyncio.create_task(self._keepalive())

    async def stop(self) -> None:
        if self._keepalive_task:
            self._keepalive_task.cancel()
        for t in list(self._bg):
            t.cancel()
        await self._persist()
        for obj in (self.login_ctx, self.login_browser, self.ctx, self.headless):
            try:
                if obj:
                    await obj.close()
            except Exception:
                pass
        if self.pw:
            await self.pw.stop()

    async def _launch(self, headless: bool) -> Browser:
        assert self.pw
        kwargs: dict[str, Any] = {"headless": headless}
        exe = _chromium_path()
        if exe:
            kwargs["executable_path"] = exe
        return await self.pw.chromium.launch(**kwargs)

    def _spawn(self, coro) -> asyncio.Task:
        t = asyncio.create_task(coro)
        self._bg.add(t)
        t.add_done_callback(self._bg.discard)
        return t

    @staticmethod
    async def _close_later(ctx: BrowserContext) -> None:
        # Låt pågående anrop på den gamla kontexten bli klara först.
        await asyncio.sleep(OLD_CTX_GRACE_SECONDS)
        try:
            await ctx.close()
        except Exception:
            pass

    async def _open_headless(self) -> None:
        async with self._headless_lock:
            if self.headless and not self.headless.is_connected():
                self.headless = None  # kraschad/dödad, starta om
            if not self.headless:
                self.headless = await self._launch(headless=True)
            new = await self.headless.new_context(storage_state=str(STATE_FILE))
            old, self.ctx = self.ctx, new
            if old:
                self._spawn(self._close_later(old))

    async def _persist(self) -> None:
        """Spara uppdaterade cookies från API-kontexten."""
        if self.ctx and not self.expired:
            try:
                await self.ctx.storage_state(path=str(STATE_FILE))
                os.chmod(STATE_FILE, 0o600)
            except Exception:
                pass

    async def _keepalive(self) -> None:
        """Håller hubb-sessionen vid liv så att man slipper logga in hela tiden."""
        while True:
            await asyncio.sleep(KEEPALIVE_SECONDS)
            if not self.ctx:
                continue
            if self.expired:
                # Cookies kan fortfarande gälla (t.ex. efter ett enstaka 403): kolla igen.
                if await self._check_auth() is True:
                    self.expired = False
                continue
            try:
                ok = await self.call("POST", "/authentication/authentication/isauthenticated/")
                if ok is False:
                    self.expired = True
                else:
                    await self._persist()
            except SessionExpired:
                pass
            except Exception:
                pass

    # ---------- inloggning ----------

    async def begin_login(self) -> None:
        if self.login_status == "waiting" and self.login_page and not self.login_page.is_closed():
            return
        await self.close_login_window()
        self.login_status = "waiting"
        self.login_error = None
        gen = self._login_gen
        try:
            self.login_browser = await self._launch(headless=False)
            self._watch_browser(self.login_browser)
            self.login_ctx = await self.login_browser.new_context(viewport=None)
            self.login_ctx.on("response", self._on_response)
            self.login_page = await self.login_ctx.new_page()
            await self.login_page.goto(START_URL)
        except Exception as e:  # noqa: BLE001
            self.login_status = "error"
            self.login_error = str(e)
            await self.close_login_window()
            return
        if gen != self._login_gen:
            return  # fönstret stängdes medan det öppnades
        self._watch_task = self._spawn(self._watch_login(gen))

    def _watch_browser(self, browser: Browser) -> None:
        """Nollställ fönsterfälten om användaren stänger det synliga Chromium."""
        def gone(_: Any) -> None:
            if self.login_browser is browser:
                self.login_ctx = self.login_browser = self.login_page = None
                if self.login_status == "waiting":
                    self.login_status = "error"
                    self.login_error = "Fönstret stängdes innan inloggningen var klar."
                self._login_gen += 1
        browser.on("disconnected", gone)

    @staticmethod
    async def _page_is_hub(page: Page) -> bool:
        """Sann när hubbens app har laddat (inte ett inloggningsformulär)."""
        try:
            return await page.evaluate(
                """() => !document.querySelector('input[type=password]')
                       && !!(window.IMHome && IMHome.home && IMHome.home.homeData)"""
            )
        except Exception:
            return False

    async def _watch_login(self, gen: int) -> None:
        deadline = time.time() + 600
        stable = 0
        try:
            while self.login_status == "waiting" and time.time() < deadline:
                await asyncio.sleep(1)
                if gen != self._login_gen:
                    return  # ett nyare inloggningsförsök (eller stängt fönster) gäller
                page = self.login_page
                if not page or page.is_closed():
                    self.login_status = "error"
                    self.login_error = "Fönstret stängdes innan inloggningen var klar."
                    await self.close_login_window()
                    return
                ok = _looks_logged_in(page.url) and await self._page_is_hub(page)
                stable = stable + 1 if ok else 0
                if stable >= 2:
                    try:
                        await self.finish_login(close_window=True)
                    except LoginIncomplete:
                        stable = 0  # sidan bytte mitt i, vänta vidare
                        continue
                    return
            if self.login_status == "waiting" and gen == self._login_gen:
                self.login_status = "error"
                self.login_error = "Inloggningen tog för lång tid (10 min)."
                await self.close_login_window()
        except Exception as e:  # noqa: BLE001
            if gen == self._login_gen:
                self.login_status = "error"
                self.login_error = str(e) or "Inloggningen misslyckades."
                await self.close_login_window()

    async def finish_login(self, close_window: bool = True) -> None:
        async with self._login_lock:
            if not self.login_ctx:
                if self.login_status == "done":
                    return  # redan klar (vakten hann före)
                raise RuntimeError("Ingen inloggning pågår.")
            page = self.login_page
            if not page or page.is_closed() or not _looks_logged_in(page.url) or not await self._page_is_hub(page):
                raise LoginIncomplete("Inte inloggad än.")
            # Skriv till temporär fil och ersätt state.json först när allt gått bra.
            tmp = STATE_FILE.with_suffix(".json.tmp")
            await self.login_ctx.storage_state(path=str(tmp))
            os.chmod(tmp, 0o600)
            os.replace(tmp, STATE_FILE)
            await self._open_headless()
            self.expired = False
            self.login_status = "done"
            for cb in self.on_login:
                try:
                    cb()
                except Exception:
                    pass
            if close_window:
                await self.close_login_window()

    async def close_login_window(self) -> None:
        self._login_gen += 1
        objs = (self.login_ctx, self.login_browser)
        # Nollställ före close() så att "disconnected"-hanteraren inte tolkar det som ett fel.
        self.login_ctx = self.login_browser = self.login_page = None
        for obj in objs:
            try:
                if obj:
                    await obj.close()
            except Exception:
                pass
        if self.login_status == "waiting":
            self.login_status = "idle"

    async def open_hub_window(self) -> None:
        """Öppna originalhubben i ett synligt fönster med sparad session."""
        await self.close_login_window()
        try:
            self.login_browser = await self._launch(headless=False)
            self._watch_browser(self.login_browser)
            self.login_ctx = await self.login_browser.new_context(
                viewport=None, storage_state=str(STATE_FILE) if STATE_FILE.exists() else None
            )
            self.login_ctx.on("response", self._on_response)
            page = self.login_page = await self.login_ctx.new_page()

            def closed(_: Any) -> None:
                if self.login_page is page:
                    self._spawn(self.close_login_window())
            page.on("close", closed)
            await page.goto(START_URL)
        except Exception as e:  # noqa: BLE001
            await self.close_login_window()
            raise RuntimeError(f"Kunde inte öppna hubben: {e}") from e

    async def logout(self) -> None:
        await self.close_login_window()
        if self.ctx:
            try:
                await self.ctx.close()
            except Exception:
                pass
            self.ctx = None
        STATE_FILE.unlink(missing_ok=True)
        self.login_status = "idle"
        self.expired = False

    # ---------- utforskare (fångar hubbens egna XHR-anrop) ----------

    async def _on_response(self, resp: Response) -> None:
        try:
            req = resp.request
            if req.resource_type not in ("xhr", "fetch"):
                return
            if "infomentor" not in (urlparse(resp.url).hostname or ""):
                return
            if "json" not in (resp.headers.get("content-type") or ""):
                return
            body = await resp.text()
            entry = {
                "t": time.strftime("%Y-%m-%d %H:%M:%S"),
                "method": req.method,
                "url": resp.url,
                "status": resp.status,
                "request": req.post_data,
                "response": body[:20000],
                "truncated": len(body) > 20000,
            }
        except Exception:
            return
        self.captures.append(entry)
        self.captures = self.captures[-300:]
        with CAPTURE_FILE.open("a") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        os.chmod(CAPTURE_FILE, 0o600)

    def clear_captures(self) -> None:
        self.captures.clear()
        CAPTURE_FILE.unlink(missing_ok=True)

    # ---------- API ----------

    @property
    def logged_in(self) -> bool:
        return self.ctx is not None and not self.expired

    async def _check_auth(self) -> bool | None:
        """Fråga hubben direkt om sessionen gäller. None = gick inte att avgöra."""
        ctx = self.ctx
        if not ctx:
            return False
        try:
            async with self.sem:
                resp = await ctx.request.post(
                    HUB + "/authentication/authentication/isauthenticated/",
                    headers={"Accept": "application/json", "X-Requested-With": "XMLHttpRequest"},
                    data={},
                )
                raw = await resp.body()
        except (PlaywrightError, asyncio.TimeoutError):
            return None
        if resp.status in (401, 403) or not _looks_logged_in(resp.url):
            return False
        if resp.status >= 400:
            return None
        try:
            return json.loads(raw.decode("utf-8", "replace")) is True
        except json.JSONDecodeError:
            return False

    async def fetch(
        self, method: str, path: str, body: dict | None = None, form: bool = False,
        allow_offhost: bool = False,
    ) -> tuple[int, dict[str, str], bytes, str]:
        """Rått anrop. Returnerar (status, headers, bytes, slutlig url).

        allow_offhost: filer får omdirigeras till annan värd (CDN/lagring) utan att
        det räknas som utloggning, så länge målet inte ser ut som en inloggningssida.
        """
        if not self.ctx or self.expired:
            raise SessionExpired()
        if not path.startswith("/") or path.startswith("//"):
            raise ValueError("Ogiltig sökväg")
        url = HUB + path
        headers = {"Accept": "application/json, text/plain, */*", "X-Requested-With": "XMLHttpRequest"}
        if method.upper() == "GET" and path == "/":
            headers = {"Accept": "text/html"}  # startsidan ger 500 med XHR-header
        try:
            async with self.sem:
                if method.upper() == "GET":
                    resp = await self.ctx.request.get(url, headers=headers)
                elif form:
                    data = {k: "" if v is None else str(v) for k, v in (body or {}).items()}
                    resp = await self.ctx.request.post(url, headers=headers, form=data)
                else:
                    resp = await self.ctx.request.post(url, headers=headers, data=body or {})
                raw = await resp.body()
        except (PlaywrightError, asyncio.TimeoutError) as e:
            raise UpstreamUnavailable(str(e).splitlines()[0] if str(e) else "Hubben svarar inte") from e
        if allow_offhost and urlparse(resp.url).hostname != "hub.infomentor.se":
            offhost_login = _is_login_url(resp.url)
        else:
            offhost_login = not _looks_logged_in(resp.url)
        if offhost_login:
            self.expired = True
            raise SessionExpired()
        if resp.status in (401, 403):
            # Ett enskilt förbjudet anrop (t.ex. vårdnadshavar-endpoint för elevkonto)
            # betyder inte att sessionen är slut. Bekräfta innan vi markerar utgången.
            if await self._check_auth() is False:
                self.expired = True
                raise SessionExpired()
        return resp.status, resp.headers, raw, resp.url

    async def call(
        self, method: str, path: str, body: dict | None = None, form: bool = False
    ) -> Any:
        status, headers, raw, _ = await self.fetch(method, path, body, form)
        text = raw.decode("utf-8", "replace")
        ctype = headers.get("content-type", "")
        if status >= 400:
            raise RuntimeError(f"{status} från {path}: {text[:300]}")
        if "text/html" in ctype and 'type="password"' in text.lower():
            self.expired = True
            raise SessionExpired()
        self.last_ok = time.time()
        if "json" in ctype:
            return json.loads(text) if text.strip() else None
        return text

    async def home_data(self) -> dict[str, Any]:
        """Hubbens inbäddade startdata: appar, konto, elever."""
        html = await self.call("GET", "/")
        if not isinstance(html, str):
            return {}
        marker = "IMHome.home.homeData = "
        i = html.find(marker)
        if i < 0:
            return {}
        data, _ = json.JSONDecoder().raw_decode(html, i + len(marker))
        return data


hub = Hub()
