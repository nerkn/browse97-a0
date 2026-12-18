"""browse97: Chrome automation over CDP as one tool — port of the pi extension browse97 for A0 Lite.

One owned tab per session: open, navigate, snapshot, real click/type/hover/drag/keys, fuzzy fill,
upload, page eval, wait, tab listing and switching. Per-site helpers from sites/ are injected on
every connect; their signatures rejoin the context after compaction and on the next navigation.
"""

import asyncio
import base64
import json
import os
from pathlib import Path

from core import ui
from core.extensions import Call, after, before

from extensions.statusline import Item
from extensions.tools import Result, tool

from ._cdp import CDPSession, MIME_MAP, eval_text, is_selector, truncate, port as cdp_port
from ._dialog import DialogGuard
from ._keys import click_at, drag_from_to, mouse_move, press_key, type_text
from ._pagejs import (click_selector_js, click_text_js, fill_js, locate_js, snapshot_js,
                      upload_fetch_js, upload_inject_js)
from ._sites import discovery_keys, full_discovery, load_sites, short_discovery

ACTIONS = ["open", "navigate", "snapshot", "click", "fill", "upload", "eval", "evalfile", "wait",
           "alltabs", "switchtab", "pressKey", "type", "hover", "drag"]

DESCRIPTION = "Use a Chrome tab for scraping, browsing, interaction. Actions: open{url} — more actions revealed in its result."

OPEN_HINT = ("Actions (action=…): navigate{url} same tab — prefer one open, reuse via navigate · "
             "snapshot{container?,filter?,allowWhole?} lists interactive elements · "
             "click{target|x,y, js?,acceptDialog?} by selector, visible text, or coords · type{text} (click field first) · "
             "pressKey{key} · hover{target|x,y} · drag{target, to?|dx,dy?} · fill{fields} name/id/placeholder/label · "
             "upload{selector,file, mode?,url?} · eval/evalfile{expression|file, allowWhole?} page JS · "
             "wait{target,timeout?} · alltabs · switchtab{id}\n"
             "Dialogs auto-dismiss unless acceptDialog · results >5000 chars truncated unless allowWhole · "
             "docs: plugins/nerkn/browse97/README.md")

TRUNC = 5000  # snapshot/eval results are cut here, tighter than the tool layer's 20k

client = CDPSession()
dialogs = DialogGuard(client)
client.on_event = lambda method, params: asyncio.get_running_loop().create_task(dialogs.on_event(method, params))
LOCK = asyncio.Lock()
state: dict = {"sites": None, "last_helpers": "", "helpers_dirty": False, "last_report": "", "compaction_line": ""}


async def injector() -> None:
    """Inject the site helpers on every (re)connect, then collect the onload report."""
    state["sites"] = load_sites()
    if not state["sites"]:
        return
    await client.send("Page.addScriptToEvaluateOnNewDocument", {"source": state["sites"]["code"]})
    await client.evaluate(state["sites"]["code"])
    try:
        state["last_report"] = (await client.evaluate(
            "window.__b97.awaitReport ? window.__b97.awaitReport(6000) : ''")) or ""
    except Exception:
        state["last_report"] = ""


client.injector = injector


def need(p: dict, keys: list[str]) -> None:
    missing = [k for k in keys if p.get(k) in (None, "")]
    if missing:
        raise RuntimeError(f'action "{p["action"]}" requires param: {", ".join(missing)}')


def fmt_report(rep: str) -> str:
    try:
        return "\n".join(f"Site report [{k}]: {v}" for k, v in json.loads(rep).items())
    except Exception:
        return ""


async def with_report(text: str) -> str:
    if not client.target_id:
        return text
    try:
        rep = await client.evaluate(
            "window.__b97.awaitReport ? window.__b97.awaitReport(3000) : JSON.stringify(window.__b97 && window.__b97.__report || {})")
        if rep and rep != state["last_report"]:
            state["last_report"] = rep
            line = fmt_report(rep)
            if line:
                return text + "\n\n" + line
    except Exception:
        pass
    return text


async def with_discovery(text: str) -> str:
    if not state["sites"]:
        return text
    out = await with_report(text)
    keys = await discovery_keys(client)
    if not keys:
        return out
    short = short_discovery(keys)
    changed = short != state["last_helpers"]
    if changed:
        state["last_helpers"] = short
    if not changed and not state["helpers_dirty"]:
        return out
    state["helpers_dirty"] = False
    return out + "\n\n" + full_discovery(keys, state["sites"]["sigs"])


async def locate(items: list[dict]) -> list[dict]:
    res = json.loads(await client.evaluate(locate_js(items)))
    if not res.get("ok"):
        raise RuntimeError(res.get("error", "locate failed"))
    blocked = next((pt for pt in res["points"] if pt.get("covered")), None)
    if blocked:
        raise RuntimeError(f'{blocked["el"]} is covered by {blocked["covered"]} — dismiss it first, or pass js: true for click')
    return res["points"]


async def with_dialogs(accept: bool, run) -> str:
    dialogs.arm(accept)
    try:
        text = await run()
    finally:
        dialogs.disarm()
    note = await client.detect_tab_changes()
    if note:
        text += "\n\n" + note
    await dialogs.settle()
    handled = dialogs.drain()
    if handled:
        text += "\n\n" + handled
    return text


def half_point(p: dict, action: str) -> None:
    if (p.get("x") is not None) != (p.get("y") is not None):
        raise RuntimeError(f"{action}: give both x and y, or target")


SCHEMA = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ACTIONS, "description": "Which browser operation to run"},
        "url": {"type": "string", "description": "[open,navigate] URL to open/navigate to; [upload mode=fetch] submit endpoint"},
        "target": {"type": "string", "description": "[click,hover,drag,wait] CSS selector or visible text"},
        "fields": {"type": "object", "additionalProperties": {"type": "string"},
                   "description": "[fill] map of field matcher to value; [upload mode=fetch] extra form fields"},
        "selector": {"type": "string", "description": "[upload] CSS selector for the file input"},
        "file": {"type": "string", "description": "[upload,evalfile] local file path (absolute or relative to cwd)"},
        "mode": {"type": "string", "description": "[upload] inject (default) | fetch"},
        "field": {"type": "string", "description": "[upload mode=fetch] file field name; defaults to input name or 'file'"},
        "method": {"type": "string", "description": "[upload mode=fetch] HTTP method (default POST)"},
        "expression": {"type": "string", "description": "[eval] JavaScript to evaluate in the page"},
        "container": {"type": "string", "description": "[snapshot] CSS selector to scope the snapshot"},
        "filter": {"type": "string", "description": "[snapshot] CSS selector to filter elements (e.g. 'a,button')"},
        "timeout": {"type": "number", "description": "[wait] max wait in ms (default 10000)"},
        "id": {"type": "string", "description": "[switchtab] tab id from alltabs"},
        "allowWhole": {"type": "boolean", "description": "[snapshot,eval,evalfile] return full result without truncation"},
        "x": {"type": "number", "description": "[click,hover] viewport x coordinate instead of target"},
        "y": {"type": "number", "description": "[click,hover] viewport y coordinate instead of target"},
        "to": {"type": "string", "description": "[drag] end element (CSS selector or visible text); omit to use dx/dy"},
        "dx": {"type": "number", "description": "[drag] horizontal distance in px when no end element"},
        "dy": {"type": "number", "description": "[drag] vertical distance in px when no end element"},
        "key": {"type": "string", "description": "[pressKey] key or combo: Enter, Tab, Escape, ArrowDown, Ctrl+a, Shift+Tab, A"},
        "text": {"type": "string", "description": "[type] text to type into the focused element"},
        "acceptDialog": {"type": "boolean",
                         "description": "accept the page's native dialog (alert/confirm/prompt/leave-page) during this action instead of dismissing it"},
        "js": {"type": "boolean", "description": "[click] synthetic el.click() instead of a real mouse click"},
    },
    "required": ["action"],
}


@tool("browse97", DESCRIPTION, SCHEMA)
async def browse97(action: str, url: str = "", target: str = "", fields: dict | None = None,
                   selector: str = "", file: str = "", mode: str = "", field: str = "", method: str = "",
                   expression: str = "", container: str = "", filter: str = "", timeout: float | None = None,
                   id: str = "", allowWhole: bool = False, x: float | None = None, y: float | None = None,
                   to: str = "", dx: float | None = None, dy: float | None = None, key: str = "",
                   text: str = "", acceptDialog: bool = False, js: bool = False) -> str | Result:
    p = {"action": action, "url": url, "target": target, "fields": fields, "selector": selector,
         "file": file, "mode": mode, "field": field, "method": method, "expression": expression,
         "container": container, "filter": filter, "timeout": timeout, "id": id, "allowWhole": allowWhole,
         "x": x, "y": y, "to": to, "dx": dx, "dy": dy, "key": key, "text": text,
         "acceptDialog": acceptDialog, "js": js}
    async with LOCK:
        if action == "open":
            need(p, ["url"])
            info = await client.start(p["url"])
            return await with_discovery(f"Tab opened: {info['url']} ({info['id']})\n\n{OPEN_HINT}")

        if action == "navigate":
            need(p, ["url"])
            accept = bool(p.get("acceptDialog", True))

            async def run_nav():
                await client.send("Page.navigate", {"url": p["url"]})
                await asyncio.sleep(2)
                return "Navigated to: " + str(await client.evaluate("document.location.href"))

            return await with_discovery(await with_dialogs(accept, run_nav))

        if action == "snapshot":
            result = await client.evaluate(snapshot_js(p.get("container") or "", p.get("filter") or ""))
            out = eval_text(result)
            return truncate(out, TRUNC, "snapshot", "Use container/filter to scope the result, or pass allowWhole: true.") if not allowWhole else out

        if action == "click":
            half_point(p, "click")
            point = p.get("x") is not None and p.get("y") is not None
            if not point:
                need(p, ["target"])

            async def run_click():
                if p.get("js"):
                    js_expr = click_selector_js(p["target"]) if is_selector(p["target"]) else click_text_js(p["target"])
                    return eval_text(await client.evaluate(js_expr))
                if point:
                    await click_at(client, p["x"], p["y"])
                    return f"Clicked: ({p['x']}, {p['y']})"
                [pt] = await locate([{"t": p["target"], "sel": is_selector(p["target"])}])
                await click_at(client, pt["x"], pt["y"])
                return f'Clicked: {pt["el"]} "{pt["text"]}" at ({pt["x"]}, {pt["y"]})'

            return await with_report(await with_dialogs(bool(p.get("acceptDialog")), run_click))

        if action == "hover":
            half_point(p, "hover")
            point = p.get("x") is not None and p.get("y") is not None
            if not point:
                need(p, ["target"])

            async def run_hover():
                if point:
                    await mouse_move(client, p["x"], p["y"])
                    return f"Hovered: ({p['x']}, {p['y']})"
                [pt] = await locate([{"t": p["target"], "sel": is_selector(p["target"])}])
                await mouse_move(client, pt["x"], pt["y"])
                return f'Hovered: {pt["el"]} at ({pt["x"]}, {pt["y"]})'

            return await with_dialogs(False, run_hover)

        if action == "drag":
            need(p, ["target"])
            if not p.get("to") and p.get("dx") is None and p.get("dy") is None:
                raise RuntimeError('action "drag" requires param: to, or dx/dy')

            async def run_drag():
                src = {"t": p["target"], "sel": is_selector(p["target"])}
                if p.get("to"):
                    pts = await locate([src, {"t": p["to"], "sel": is_selector(p["to"])}])
                else:
                    [a] = await locate([src])
                    pts = [a, {"x": a["x"] + float(p.get("dx") or 0), "y": a["y"] + float(p.get("dy") or 0)}]
                await drag_from_to(client, pts[0], pts[1])
                return f'Dragged: {pts[0].get("el") or p["target"]} ({pts[0]["x"]}, {pts[0]["y"]}) → ({pts[1]["x"]}, {pts[1]["y"]})'

            return await with_dialogs(False, run_drag)

        if action == "pressKey":
            need(p, ["key"])

            async def run_key():
                await press_key(client, p["key"])
                return f"Pressed: {p['key']}"

            return await with_dialogs(bool(p.get("acceptDialog")), run_key)

        if action == "type":
            need(p, ["text"])

            async def run_type():
                await type_text(client, p["text"])
                return "Typed: " + json.dumps(p["text"])

            return await with_dialogs(bool(p.get("acceptDialog")), run_type)

        if action == "fill":
            need(p, ["fields"])
            return await with_dialogs(False, lambda: client.evaluate(fill_js(p["fields"])))

        if action == "upload":
            need(p, ["selector", "file"])
            resolved = Path(p["file"]) if os.path.isabs(p["file"]) else Path.cwd() / p["file"]
            if not resolved.exists():
                raise RuntimeError(f"File not found: {resolved}")
            b64 = base64.b64encode(resolved.read_bytes()).decode()
            mime = MIME_MAP.get(resolved.suffix.lower(), "application/octet-stream")
            name = resolved.name

            async def run_upload():
                if (p.get("mode") or "inject").lower() == "fetch":
                    js = upload_fetch_js(b64, mime, name, p["selector"], p.get("url") or "", p.get("field") or "",
                                         p.get("fields") or {}, (p.get("method") or "POST").upper())
                else:
                    js = upload_inject_js(b64, mime, name, p["selector"])
                return eval_text(await client.evaluate(js))

            return await with_dialogs(False, run_upload)

        if action == "eval":
            need(p, ["expression"])
            out = eval_text(await with_dialogs(bool(p.get("acceptDialog")), lambda: client.evaluate(p["expression"])))
            return truncate(out, TRUNC, "eval result", "Scope your JS expression to return less data, or pass allowWhole: true.") if not allowWhole else out

        if action == "evalfile":
            need(p, ["file"])
            resolved = Path(p["file"]) if os.path.isabs(p["file"]) else Path.cwd() / p["file"]
            if not resolved.exists():
                raise RuntimeError(f"File not found: {resolved}")
            out = eval_text(await with_dialogs(False, lambda: client.evaluate(resolved.read_text())))
            return truncate(out, TRUNC, "eval result", "Scope the file's JS to return less data, or pass allowWhole: true.") if not allowWhole else out

        if action == "wait":
            need(p, ["target"])
            sel = is_selector(p["target"])
            limit = float(p.get("timeout") or 10000)
            loop = asyncio.get_running_loop()
            began = loop.time()
            while (loop.time() - began) * 1000 < limit:
                found = await client.evaluate(
                    f"!!document.querySelector({json.dumps(p['target'])})" if sel
                    else f"document.body.textContent.includes({json.dumps(p['target'])})")
                if found:
                    return f"Found: {p['target']} ({round((loop.time() - began) * 1000)}ms)"
                await asyncio.sleep(0.5)
            raise RuntimeError(f"Timeout: {p['target']} ({round(limit)}ms)")

        if action == "alltabs":
            tabs = await client.list_tabs()
            if not tabs:
                return "No tabs open. Chrome may not be running."
            return "\n".join(f"{t['id']}  {t['url']}  {t['title']}" for t in tabs)

        if action == "switchtab":
            need(p, ["id"])
            info = await client.switch_tab(p["id"])
            return await with_discovery(f"Switched to: {info['url']} ({info['id']})")

        raise RuntimeError(f"Unknown action: {action}. Valid: {', '.join(ACTIONS)}")


@after("core.kernel.start", order=300)
def boot(call: Call) -> None:
    """Tell the session whether Chrome answers on the debug port, without holding up the start."""
    if not os.environ.get("A0LITE_SESSION"):
        return
    asyncio.get_running_loop().create_task(startup_notice())


async def startup_notice() -> None:
    try:
        await asyncio.wait_for(client.fetch_json("/json/version"), 3)
        ui.write(ui.paint(f"browse97: Chrome ready on port {cdp_port()}", "muted"))
    except Exception:
        ui.write(ui.paint("browse97: Chrome not running — will auto-launch on browse97", "muted"))


@before("extensions.compact.compact")
async def pre_compact(call: Call) -> None:
    """Collect the site-helper signatures before the conversation is replaced by a summary."""
    if client.target_id and state["sites"]:
        keys = await discovery_keys(client)
        state["compaction_line"] = full_discovery(keys, state["sites"]["sigs"]) if keys else ""
    else:
        state["compaction_line"] = ""
    state["helpers_dirty"] = True


@after("extensions.compact.summary")
def compact_discovery(call: Call) -> None:
    """The helpers survive compaction: their signatures join the summary text."""
    line = state["compaction_line"]
    if line:
        call.result += "\n\n" + line


@after("extensions.commands.shutdown")
def bye(call: Call) -> None:
    try:
        asyncio.get_running_loop().create_task(client.shutdown())
    except RuntimeError:  # no loop, as in a one-shot command: close inline
        asyncio.run(client.shutdown())


@after("extensions.statusline.items", order=2)
def item(call: Call) -> None:
    text = ""
    if client.target_id and client.ws and not client.ws.closed:
        url = client.known_tabs.get(client.target_id, {}).get("url", "")
        host = url.split("/")[2] if url.count("/") >= 2 else ""
        text = f"⧉ {host}".rstrip()
    call.result["browse97"] = Item(text, "Browse97 tab")
