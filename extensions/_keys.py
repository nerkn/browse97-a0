"""Real (trusted) input over CDP: keys, typing, mouse. No core imports."""

import asyncio

from ._cdp import CDPSession

NAMED = {
    "Enter": ("Enter", 13), "Tab": ("Tab", 9), "Escape": ("Escape", 27), "Backspace": ("Backspace", 8),
    "Delete": ("Delete", 46), "Insert": ("Insert", 45), "ArrowUp": ("ArrowUp", 38), "ArrowDown": ("ArrowDown", 40),
    "ArrowLeft": ("ArrowLeft", 37), "ArrowRight": ("ArrowRight", 39), "Home": ("Home", 36), "End": ("End", 35),
    "PageUp": ("PageUp", 33), "PageDown": ("PageDown", 34), "Space": ("Space", 32),
}
NAMED |= {f"F{i}": (f"F{i}", 111 + i) for i in range(1, 13)}

PUNCT = {
    "`": ("Backquote", 192), "-": ("Minus", 189), "=": ("Equal", 187), "[": ("BracketLeft", 219),
    "]": ("BracketRight", 221), "\\": ("Backslash", 220), ";": ("Semicolon", 186), "'": ("Quote", 222),
    ",": ("Comma", 188), ".": ("Period", 190), "/": ("Slash", 191),
}

SHIFTED = {
    "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0",
    "_": "-", "+": "=", ":": ";", '"': "'", "<": ",", ">": ".", "?": "/", "|": "\\",
}
UNSHIFTED = {base: shifted for shifted, base in SHIFTED.items()}

MODIFIERS = {"alt": 1, "option": 1, "ctrl": 2, "control": 2, "meta": 4, "cmd": 4, "super": 4, "shift": 8}


def key_def(name: str):
    if name == " ":
        name = "Space"
    if name in NAMED:
        code, key_code = NAMED[name]
        text = " " if name == "Space" else ""
        return {"key": text or name, "code": code, "keyCode": key_code, "text": text, "modifiers": 0}
    if len(name) != 1:
        return None
    base = SHIFTED.get(name, name)
    if base.isalpha() and len(base) == 1:
        code, key_code = "Key" + base.upper(), ord(base.upper())
    elif base.isdigit():
        code, key_code = "Digit" + base, ord(base)
    elif base in PUNCT:
        code, key_code = PUNCT[base]
    else:
        return None
    return {"key": name, "code": code, "keyCode": key_code, "text": name, "modifiers": 0}


def parse_key(combo: str):
    rest = combo.strip() or combo
    modifiers = 0
    for _ in range(4):
        head, sep, tail = rest.partition("+")
        if not sep or not tail:
            break
        mod = MODIFIERS.get(head.lower())
        if not mod:
            return None
        modifiers |= mod
        rest = tail
    if rest == "+":  # the partition ate the plus: "++" means the key "+"
        rest = "+"
    defn = key_def(rest)
    if not defn:
        return None
    if modifiers & 8 and defn["text"]:
        shifted = UNSHIFTED.get(defn["text"]) or (defn["text"].upper() if defn["text"].isalpha() else "")
        if shifted:
            defn = {**defn, "key": shifted, "text": shifted}
    return {**defn, "modifiers": modifiers}


async def press_key(client: CDPSession, combo: str) -> None:
    defn = parse_key(combo)
    if not defn:
        raise RuntimeError(f"Unknown key: {combo}")
    base = {"key": defn["key"], "code": defn["code"], "windowsVirtualKeyCode": defn["keyCode"],
            "nativeVirtualKeyCode": defn["keyCode"], "modifiers": defn["modifiers"]}
    if defn["text"] and not defn["modifiers"] & 7:
        await client.send("Input.dispatchKeyEvent", {**base, "type": "keyDown", "text": defn["text"], "unmodifiedText": defn["text"]})
    else:
        await client.send("Input.dispatchKeyEvent", {**base, "type": "rawKeyDown"})
    await client.send("Input.dispatchKeyEvent", {**base, "type": "keyUp"})


async def type_text(client: CDPSession, text: str) -> None:
    buffer = ""

    async def flush():
        nonlocal buffer
        if buffer:
            await client.send("Input.insertText", {"text": buffer})
            buffer = ""

    for ch in text:
        if ch == "\r":
            continue
        if ch in ("\n", "\t"):
            await flush()
            await press_key(client, "Enter" if ch == "\n" else "Tab")
        elif ord(ch) < 128 and key_def(ch):
            await flush()
            await press_key(client, ch)
        else:
            buffer += ch
    await flush()


async def mouse_move(client: CDPSession, x: float, y: float, button: str = "none", buttons: int = 0) -> None:
    await client.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y, "button": button, "buttons": buttons})


async def click_at(client: CDPSession, x: float, y: float) -> None:
    await mouse_move(client, x, y)
    await client.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1})
    await client.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "buttons": 0, "clickCount": 1})


async def drag_from_to(client: CDPSession, frm: dict, to: dict, steps: int = 12) -> None:
    await mouse_move(client, frm["x"], frm["y"])
    await client.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": frm["x"], "y": frm["y"], "button": "left", "buttons": 1, "clickCount": 1})
    for i in range(1, steps + 1):
        x = round(frm["x"] + (to["x"] - frm["x"]) * i / steps)
        y = round(frm["y"] + (to["y"] - frm["y"]) * i / steps)
        await mouse_move(client, x, y, "left", 1)
        await asyncio.sleep(0.016)
    await client.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": to["x"], "y": to["y"], "button": "left", "buttons": 0, "clickCount": 1})
