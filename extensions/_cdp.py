"""CDP session for browse97: Chrome discovery over HTTP, one page over WebSocket, tab ownership. No core imports."""

import asyncio
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from ._ws import WebSocket, WsError

DEFAULT_PORT = 9222
TIMEOUT = 30.0  # seconds per CDP command
MIME_MAP = {
    ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".gif": "image/gif", ".webp": "image/webp", ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def eval_text(result) -> str:
    if isinstance(result, str):
        return result
    if result is None:
        return "null"
    return json.dumps(result, ensure_ascii=False, indent=2)


def is_selector(s: str) -> bool:
    if not s:
        return False
    if s[0] in ".#[(":
        return True
    return any(c in s for c in ">+~*")


def truncate(text: str, limit: int, what: str, hint: str = "Scope the result smaller, or pass allowWhole: true.") -> str:
    if len(text) <= limit:
        return text
    return text[:limit] + f"\n\n[TRUNCATED] {what} exceeds {limit} chars. {hint}"


def port() -> int:
    return int(os.environ.get("BROWSE97_PORT") or DEFAULT_PORT)


class CDPSession:
    """One owned tab: commands, page events, Chrome launch, tab listing and switching."""

    def __init__(self) -> None:
        self.ws: WebSocket | None = None
        self.ident = 0
        self.pending: dict[int, asyncio.Future] = {}
        self.page_ws_url = ""
        self._target_id = ""
        self.chrome_proc = None
        self.known_tabs: dict[str, dict] = {}
        self.pending_window_open = False
        self.injector = None  # async fn() run on every (re)connect
        self.on_event = None  # fn(method, params)
        self.receive_task: asyncio.Task | None = None
        self.readers: dict[int, str] = {}  # switchtab ids for open/navigate

    @property
    def target_id(self) -> str:
        return self._target_id

    async def fetch_json(self, path: str, method: str = "GET") -> object:
        url = f"http://127.0.0.1:{port()}{path}"
        request = urllib.request.Request(url, method=method)
        loop = asyncio.get_running_loop()
        try:
            data = await asyncio.wait_for(loop.run_in_executor(None, lambda: urllib.request.urlopen(request, timeout=5).read()), 8)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise RuntimeError(f"Chrome on port {port()} unreachable ({getattr(e, 'reason', e)})") from e
        try:
            return json.loads(data)
        except Exception:
            return data.decode(errors="replace")

    def chrome_path(self) -> str:
        return os.environ.get("BROWSE97_CHROME") or "google-chrome-stable"

    def user_data_dir(self) -> str:
        return os.environ.get("BROWSE97_USER_DIR") or str(Path.home() / ".browse97-chrome")

    def display(self) -> str:
        screen = os.environ.get("BROWSE97_XEPHYR_SCREEN") or ""
        if screen:
            return os.environ.get("BROWSE97_DISPLAY") or ":2"
        return os.environ.get("BROWSE97_DISPLAY") or os.environ.get("DISPLAY") or ""

    async def ensure_xephyr(self, screen: str) -> None:
        display = self.display().strip()
        if not screen or not display.startswith(":"):
            return
        lock = Path(f"/tmp/.X{display[1:].split('.')[0]}-lock")
        if lock.exists():
            return
        proc = await asyncio.create_subprocess_exec(
            os.environ.get("BROWSE97_XEPHYR_PATH") or "Xephyr", "-ac", "-br", "-screen", screen, display,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
        for _ in range(40):
            await asyncio.sleep(0.25)
            if lock.exists():
                return
            if proc.returncode is not None:
                raise RuntimeError(f"Xephyr exited with code {proc.returncode}. Is Xephyr installed?")
        raise RuntimeError(f"Xephyr did not start within 10s on display {display}")

    async def launch_chrome(self) -> None:
        Path(self.user_data_dir()).mkdir(parents=True, exist_ok=True)
        screen = os.environ.get("BROWSE97_XEPHYR_SCREEN") or ""
        await self.ensure_xephyr(screen)
        args = [
            f"--remote-debugging-port={port()}", "--no-first-run", "--disable-background-networking",
            "--disable-client-side-phishing-detection", "--disable-default-apps", "--disable-hang-monitor",
            "--disable-popup-blocking", "--disable-prompt-on-repost", "--disable-sync", "--no-default-browser-check",
            f"--user-data-dir={self.user_data_dir()}",
        ]
        if screen:
            args.append("--disable-gpu")
        args.append("about:blank")
        env = os.environ | {"DISPLAY": self.display()}
        proc = await asyncio.create_subprocess_exec(
            self.chrome_path(), *args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
            start_new_session=True, env=env)
        self.chrome_proc = proc

    async def is_running(self) -> bool:
        try:
            await self.fetch_json("/json/version")
            return True
        except RuntimeError:
            return False

    async def create_tab(self, url: str) -> dict:
        result = await self.fetch_json(f"/json/new?{urllib.parse.quote(url, safe='')}", method="PUT")
        if not isinstance(result, dict) or not result.get("webSocketDebuggerUrl"):
            raise RuntimeError(f"Failed to create tab on port {port()}. Chrome responded but no tab was created.")
        return result

    async def start(self, url: str) -> dict:
        await self.disconnect()
        if not await self.is_running():
            await self.launch_chrome()
            for _ in range(30):
                await asyncio.sleep(0.5)
                if await self.is_running():
                    break
            else:
                raise RuntimeError(f"Chrome did not start within 15s ({self.chrome_path()})")
        page = await self.create_tab(url)
        self.page_ws_url = page["webSocketDebuggerUrl"]
        self._target_id = page["id"]
        await self.connect()
        self.known_tabs = {t["id"]: t for t in await self.list_tabs()}
        return {"url": page.get("url", url), "title": page.get("title", ""), "id": page["id"]}

    async def connect(self) -> None:
        ws = WebSocket()
        host, _, port_path = self.page_ws_url.removeprefix("ws://").partition(":")
        ws_port, _, path = port_path.partition("/")
        await ws.connect(host, int(ws_port), "/" + path)
        self.ws = ws
        self.receive_task = asyncio.get_running_loop().create_task(self.receive_loop())
        try:
            await self.send("Page.enable")
            if self.injector:
                await self.injector()
        except asyncio.CancelledError:
            raise
        except Exception:
            pass

    async def receive_loop(self) -> None:
        ws = self.ws
        try:
            while ws and ws is self.ws:
                text = await ws.receive()
                if text is None:
                    break
                msg = json.loads(text)
                method = msg.get("method")
                if method and self.on_event:
                    try:
                        self.on_event(method, msg.get("params") or {})
                    except Exception:
                        pass
                if method == "Page.windowOpen":
                    self.pending_window_open = True
                ident = msg.get("id")
                if ident in self.pending:
                    fut = self.pending.pop(ident)
                    if not fut.done():
                        if "error" in msg:
                            fut.set_exception(RuntimeError(msg["error"].get("message", "CDP error")))
                        else:
                            fut.set_result(msg.get("result"))
        except (WsError, asyncio.IncompleteReadError, ConnectionError, OSError):
            pass
        except asyncio.CancelledError:
            raise
        finally:
            for fut in self.pending.values():
                if not fut.done():
                    fut.set_exception(RuntimeError("CDP connection lost"))
            self.pending.clear()

    async def send(self, method: str, params: dict | None = None) -> object:
        if not self.ws or self.ws.closed:
            if not self.page_ws_url:
                raise RuntimeError("No browser tab. Use browse97 action=open first.")
            await self.connect()
        self.ident += 1
        ident = self.ident
        fut = asyncio.get_running_loop().create_future()
        self.pending[ident] = fut
        await self.ws.send(json.dumps({"id": ident, "method": method, "params": params or {}}))
        try:
            return await asyncio.wait_for(fut, TIMEOUT)
        except asyncio.TimeoutError:
            self.pending.pop(ident, None)
            raise RuntimeError(f"Timeout: {method}") from None

    async def evaluate(self, expression: str):
        result = await self.send("Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True})
        value = (result or {}).get("result")
        if not value:
            raise RuntimeError("No result from evaluate")
        if value.get("type") == "object" and value.get("subtype") == "error":
            raise RuntimeError(value.get("description", "page error"))
        return value.get("value")

    async def list_tabs(self) -> list[dict]:
        tabs = await self.fetch_json("/json/list")
        if not isinstance(tabs, list):
            return []
        return [{"id": t.get("id"), "url": t.get("url"), "title": t.get("title") or ""}
                for t in tabs if isinstance(t, dict) and t.get("type") == "page" and t.get("id")]

    async def detect_tab_changes(self) -> str:
        async def diff():
            tabs = await self.list_tabs()
            ids = {t["id"] for t in tabs}
            opened = [t for t in tabs if t["id"] not in self.known_tabs]
            closed = [t for t in self.known_tabs.values() if t["id"] not in ids]
            return tabs, opened, closed
        tabs, opened, closed = await diff()
        if self.pending_window_open and not opened:
            for _ in range(10):
                await asyncio.sleep(0.15)
                tabs, opened, closed = await diff()
                if opened:
                    break
        self.pending_window_open = False
        for t in tabs:
            self.known_tabs[t["id"]] = t
        for t in closed:
            self.known_tabs.pop(t["id"], None)
        if not opened and not closed:
            return ""
        parts = []
        if opened:
            parts.append("Tabs opened (switchtab to connect):")
            parts += [f"\t{t['url']} (id={t['id']})" for t in opened]
        if closed:
            parts.append("Tabs closed:")
            parts += [f"\t{t['url']} (id={t['id']})" for t in closed]
        return "\n".join(parts)

    async def switch_tab(self, target_id: str) -> dict:
        tabs = await self.fetch_json("/json/list")
        if not isinstance(tabs, list):
            raise RuntimeError("No tabs found")
        tab = next((t for t in tabs if isinstance(t, dict) and t.get("id") == target_id and t.get("type") == "page"), None)
        if not tab:
            raise RuntimeError("Tab not found: " + str(target_id))
        if not tab.get("webSocketDebuggerUrl"):
            raise RuntimeError("Tab has no debugger URL: " + str(target_id))
        await self.disconnect()
        self.page_ws_url = tab["webSocketDebuggerUrl"]
        self._target_id = tab["id"]
        await self.connect()
        return {"url": tab.get("url", ""), "title": tab.get("title", ""), "id": tab["id"]}

    async def disconnect(self) -> None:
        task, self.receive_task = self.receive_task, None
        ws, self.ws = self.ws, None
        if ws:
            await ws.close()
        if task:
            task.cancel()

    async def shutdown(self) -> None:
        await self.disconnect()
