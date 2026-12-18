"""Per-site helper injection: bootstrap JS from sites/sites.json, discovery lines. Port of sites.ts."""

import json
from pathlib import Path

SITES_DIR = Path(__file__).resolve().parent.parent / "sites"


def load_sites() -> dict | None:
    """The bootstrap code for all matching helpers, plus the signature lines for discovery."""
    manifest = SITES_DIR / "sites.json"
    if not manifest.exists():
        return None
    try:
        entries = json.loads(manifest.read_text())
    except Exception:
        return None
    files, sigs = [], {}
    for entry in entries:
        try:
            code = (SITES_DIR / entry["file"]).read_text()
            files.append({"name": entry["ns"], "match": entry["match"], "code": code, "onload": entry.get("onload")})
            if entry.get("sigs"):
                sigs[entry["ns"]] = entry["sigs"]
        except Exception:
            continue
    return {"code": bootstrap(files), "sigs": sigs}


def bootstrap(files: list[dict]) -> str:
    return f"""(() => {{
if (window.__b97 && window.__b97.__loaded) return;
window.__b97 = Object.assign(window.__b97 || {{}}, {{ __loaded: true, __report: {{}}, __pending: {{}} }});
const files = {json.dumps(files)};
const host = location.hostname;
const hit = (patterns) => patterns.includes("*") || patterns.some((p) => host === p || host.endsWith("." + p));
const runOnload = (ns, expr) => {{
\twindow.__b97.__pending[ns] = true;
\tlet tries = 0;
\tconst tick = async () => {{
\t\tlet v;
\t\ttry {{ v = await (new Function("return (" + expr + ")"))(); }} catch {{}}
\t\tif (typeof v === "string" && v) {{ window.__b97.__report[ns] = v; delete window.__b97.__pending[ns]; }}
\t\telse if (++tries < 10) setTimeout(tick, 500);
\t\telse delete window.__b97.__pending[ns];
\t}};
\ttick();
}};
for (const f of files) {{
\tif (!hit(f.match)) continue;
\ttry {{ new Function(f.code)(); if (f.onload) runOnload(f.name, f.onload); }} catch (e) {{ console.warn("[b97:" + f.name + "]", e instanceof Error ? e.message : e); }}
}}
window.__b97.awaitReport = (ms) => new Promise((res) => {{
\tconst t0 = Date.now();
\tconst tick = () => {{
\t\tif (!Object.keys(window.__b97.__pending).length || Date.now() - t0 > ms) res(JSON.stringify(window.__b97.__report));
\t\telse setTimeout(tick, 300);
\t}};
\ttick();
}});
}})();"""


async def discovery_keys(client) -> list[str]:
    try:
        raw = await client.evaluate("JSON.stringify(Object.keys(window.__b97 || {}))")
        keys = json.loads(raw)
        return keys if isinstance(keys, list) else []
    except Exception:
        return []


def short_discovery(keys: list[str]) -> str:
    return "Site helpers: " + ", ".join(keys)


def full_discovery(keys: list[str], sigs: dict) -> str:
    parts = [f"__b97.{k} {{{sigs[k]}}}" if k in sigs else f"__b97.{k}" for k in keys]
    return "Site helpers: " + ", ".join(parts) + "\nCall via browse97 eval, e.g. __b97.form.cookieBanner()"
