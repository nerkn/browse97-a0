"""JavaScript evaluated in the page: snapshot, locator, click, fill, upload. Direct port of pagejs.ts. No core imports."""

import json


def snapshot_js(container: str, filter: str) -> str:
    container_js = f"document.querySelector({json.dumps(container)})" if container else "document.body"
    return f"""(function() {{
\tconst root = {container_js};
\tif (!root) return "Container not found";
\tfunction fmt(el) {{
\t\tconst tag = el.tagName.toLowerCase();
\t\tconst parts = ["<" + tag];
\t\tconst name = el.getAttribute("name");
\t\tif (name) parts.push('name="' + name + '"');
\t\tif (el.id) parts.push('id="' + el.id + '"');
\t\tconst type = el.getAttribute("type");
\t\tif (type) parts.push('type="' + type + '"');
\t\tconst placeholder = el.getAttribute("placeholder");
\t\tif (placeholder) parts.push('placeholder="' + placeholder + '"');
\t\tconst role = el.getAttribute("role");
\t\tif (role) parts.push('role="' + role + '"');
\t\tlet info = parts.join(" ");
\t\tif (tag === "input" || tag === "textarea") {{
\t\t\tconst val = el.value || "";
\t\t\tif (val) info += ' value="' + val.substring(0, 60) + '"';
\t\t\tconst etype = el.getAttribute("type") || "";
\t\t\tif (etype === "checkbox" || etype === "radio") info += " checked=" + el.checked;
\t\t\tif (el.required) info += " required";
\t\t}}
\t\tif (tag === "select") {{
\t\t\tconst opts = Array.from(el.options).map(o => o.textContent.trim()).filter(Boolean);
\t\t\tinfo += " options:[" + opts.join("|").substring(0, 200) + "]";
\t\t\tif (el.value) info += ' selected="' + el.value + '"';
\t\t}}
\t\tif (tag === "button" || tag === "a" || role === "button") {{
\t\t\tconst text = el.textContent.trim().substring(0, 50);
\t\t\tif (text) info += ' "' + text + '"';
\t\t}}
\t\tif (tag === "label") {{
\t\t\tconst text = el.textContent.trim().substring(0, 50);
\t\t\tif (text) info += ' "' + text + '"';
\t\t\tconst forAttr = el.getAttribute("for");
\t\t\tif (forAttr) info += ' for="' + forAttr + '"';
\t\t}}
\t\treturn info + ">";
\t}}
\tconst defaultSel = 'input,textarea,select,button,a,label,[role="button"],[role="link"],[onclick]';
\tconst querySel = {json.dumps(filter)} || defaultSel;
\tconst els = root.querySelectorAll(querySel);
\tif (els.length === 0) return "No elements matching " + querySel + (root === document.body ? "" : ". Text: " + root.textContent.trim().substring(0, 300));
\treturn Array.from(els).map(fmt).join("\\n");
}})()"""


def locate_js(items: list) -> str:
    return f"""(function() {{
\tconst items = {json.dumps(items)};
\tconst CLICKABLE = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL", "SUMMARY", "OPTION"]);
\tconst ROLES = /^(button|link|option|menuitem|tab|checkbox|radio|switch|slider|treeitem)$/;
\tconst LABELS = ["aria-label", "title", "alt", "placeholder", "value"];
\tconst norm = s => (s || "").replace(/\\s+/g, " ").trim().toLowerCase();
\tconst desc = el => {{
\t\tconst cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join(".") : "";
\t\treturn el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
\t}};
\tconst clickable = el => CLICKABLE.has(el.tagName) || el.hasAttribute("onclick") || el.hasAttribute("tabindex") || ROLES.test(el.getAttribute("role") || "");
\tfunction deep(root, out) {{
\t\tfor (const el of root.querySelectorAll("*")) {{
\t\t\tout.push(el);
\t\t\tif (el.shadowRoot) deep(el.shadowRoot, out);
\t\t}}
\t\treturn out;
\t}}
\tfunction candidates(item) {{
\t\tconst want = norm(item.t);
\t\tconst out = [];
\t\tif (item.sel) {{
\t\t\tlet all;
\t\t\ttry {{ all = deep(document, []).filter(el => el.matches(item.t)); }} catch (e) {{ return null; }}
\t\t\tfor (const el of all) out.push({{ el, rank: 0 }});
\t\t\treturn out;
\t\t}}
\t\tfor (const el of deep(document, [])) {{
\t\t\tconst txt = norm(el.textContent);
\t\t\tif (txt.length > 300) continue;
\t\t\tconst labels = LABELS.map(a => norm(el.getAttribute(a))).filter(Boolean);
\t\t\tif (!txt && labels.length === 0) continue;
\t\t\tlet rank = -1;
\t\t\tif (txt === want) rank = 0;
\t\t\telse if (labels.includes(want)) rank = 1000;
\t\t\telse if (txt && txt.includes(want)) rank = 2000 + Math.min(txt.length, 999);
\t\t\telse if (labels.some(l => l.includes(want))) rank = 3000 + Math.min(txt.length, 999);
\t\t\tif (rank >= 0) out.push({{ el, rank: rank + (clickable(el) ? 0 : 500) }});
\t\t}}
\t\treturn out;
\t}}
\tconst found = [];
\tfor (const item of items) {{
\t\tconst cands = candidates(item);
\t\tif (cands === null) return JSON.stringify({{ ok: false, error: "Invalid selector: " + item.t }});
\t\tcands.sort((a, b) => a.rank - b.rank);
\t\tlet pick = null;
\t\tfor (const c of cands) {{
\t\t\tc.el.scrollIntoView({{ block: "center", inline: "center" }});
\t\t\tconst r = c.el.getBoundingClientRect();
\t\t\tif (r.width < 1 || r.height < 1) continue;
\t\t\tpick = c.el;
\t\t\tbreak;
\t\t}}
\t\tif (!pick) return JSON.stringify({{ ok: false, error: "Not found or not visible: " + item.t }});
\t\tfound.push(pick);
\t}}
\tconst points = found.map(el => {{
\t\tconst r = el.getBoundingClientRect();
\t\tconst x = Math.round(r.left + r.width / 2);
\t\tconst y = Math.round(r.top + r.height / 2);
\t\tconst hitRoot = el.getRootNode();
\t\tconst hit = (hitRoot && hitRoot.elementFromPoint ? hitRoot : document).elementFromPoint(x, y);
\t\tconst covered = hit && hit !== el && !el.contains(hit) && !hit.contains(el) ? desc(hit) : "";
\t\treturn {{ x, y, el: desc(el), text: norm(el.textContent || el.getAttribute("aria-label")).substring(0, 40), covered }};
\t}});
\tconst off = points.findIndex(p => p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight);
\tif (off >= 0) return JSON.stringify({{ ok: false, error: "Not visible after scrolling: " + items[off].t }});
\treturn JSON.stringify({{ ok: true, points }});
}})()"""


def click_selector_js(target: str) -> str:
    safe = target.replace('"', "")
    return f"""(function() {{
\tconst el = document.querySelector({json.dumps(target)});
\tif (!el) return "Not found: {safe}";
\tel.scrollIntoView({{block:"center"}});
\tel.click();
\treturn "Clicked: {safe}";
}})()"""


def click_text_js(target: str) -> str:
    safe = target.replace('"', "")
    return f"""(function() {{
\tconst targets = document.querySelectorAll('button,a,[role="button"],input[type="submit"],input[type="button"]');
\tfor (const el of targets) {{
\t\tif (el.textContent.trim().includes({json.dumps(target)})) {{
\t\t\tel.scrollIntoView({{block:"center"}});
\t\t\tel.click();
\t\t\treturn "Clicked: \\"" + el.textContent.trim().substring(0, 50) + "\\"";
\t\t}}
\t}}
\tconst all = document.querySelectorAll("*");
\tfor (const el of all) {{
\t\tif (el.childNodes.length <= 3 && el.textContent.trim() === {json.dumps(target)}) {{
\t\t\tel.scrollIntoView({{block:"center"}});
\t\t\tel.click();
\t\t\treturn "Clicked text: {safe}";
\t\t}}
\t}}
\treturn "Not found: {safe}";
}})()"""


def fill_js(fields: dict) -> str:
    return f"""(function() {{
\tconst fields = {json.dumps(fields)};
\tconst results = [];
\tfunction match(el, key) {{
\t\tconst k = key.toLowerCase();
\t\tconst name = (el.getAttribute("name") || "").toLowerCase();
\t\tconst id = (el.id || "").toLowerCase();
\t\tconst placeholder = (el.getAttribute("placeholder") || "").toLowerCase();
\t\tconst ariaLabel = (el.getAttribute("aria-label") || "").toLowerCase();
\t\tconst label = (function() {{
\t\t\tif (el.id) {{ const lbl = document.querySelector('label[for="' + el.id + '"]'); if (lbl) return lbl.textContent.trim().toLowerCase(); }}
\t\t\tconst parent = el.closest("label");
\t\t\tif (parent) return parent.textContent.trim().toLowerCase().substring(0, 60);
\t\t\tconst prev = el.previousElementSibling;
\t\t\tif (prev && prev.tagName === "LABEL") return prev.textContent.trim().toLowerCase();
\t\t\treturn "";
\t\t}})();
\t\treturn [name, id, placeholder, ariaLabel, label].some(c => c && (c === k || c.includes(k)));
\t}}
\tfor (const [key, value] of Object.entries(fields)) {{
\t\tconst inputs = document.querySelectorAll("input,textarea,select");
\t\tlet filled = false;
\t\tfor (const el of inputs) {{
\t\t\tif (!match(el, key)) continue;
\t\t\tconst tag = el.tagName.toLowerCase();
\t\t\tconst type = (el.getAttribute("type") || "").toLowerCase();
\t\t\tif (tag === "select") {{
\t\t\t\tconst opt = Array.from(el.options).find(o => o.textContent.trim().toLowerCase().includes(value.toLowerCase()) || o.value.toLowerCase().includes(value.toLowerCase()));
\t\t\t\tif (opt) {{ el.value = opt.value; el.dispatchEvent(new Event("change", {{bubbles:true}})); results.push(key + ': select "' + opt.textContent.trim().substring(0, 30) + '"'); filled = true; break; }}
\t\t\t}} else if (type === "checkbox" || type === "radio") {{
\t\t\t\tel.checked = true; el.dispatchEvent(new Event("change", {{bubbles:true}})); results.push(key + ": checked"); filled = true; break;
\t\t\t}} else {{
\t\t\t\tconst proto = tag === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
\t\t\t\tconst desc = Object.getOwnPropertyDescriptor(proto, "value");
\t\t\t\tif (desc && desc.set) desc.set.call(el, value); else el.value = value;
\t\t\t\tel.dispatchEvent(new Event("input", {{bubbles:true}}));
\t\t\t\tel.dispatchEvent(new Event("change", {{bubbles:true}}));
\t\t\t\tresults.push(key + ': "' + String(value).substring(0, 40) + '"');
\t\t\t\tfilled = true; break;
\t\t\t}}
\t\t}}
\t\tif (!filled) results.push(key + ": NOT FOUND");
\t}}
\treturn results.join("\\n");
}})()"""


def _file_js(prefix: str, b64: str, mime: str, name: str) -> str:
    return f"""(async function() {{
\tconst b64 = {json.dumps(b64)};
\tconst binary = atob(b64);
\tconst bytes = new Uint8Array(binary.length);
\tfor (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
\tconst blob = new Blob([bytes], {{type: {json.dumps(mime)}}});
\tconst file = new File([blob], {json.dumps(name)}, {{type: {json.dumps(mime)}}});
{prefix}}})()"""


def upload_inject_js(b64: str, mime: str, name: str, selector: str) -> str:
    safe_sel = selector.replace('"', "")
    safe_name = name.replace('"', "")
    prefix = f"""\tconst dt = new DataTransfer();
\tdt.items.add(file);
\tconst el = document.querySelector({json.dumps(selector)});
\tif (!el) return "Element not found: {safe_sel}";
\tel.files = dt.files;
\tel.dispatchEvent(new Event("input", {{bubbles: true}}));
\tel.dispatchEvent(new Event("change", {{bubbles: true}}));
\treturn "Uploaded: {safe_name} (" + el.files.length + " files)";
"""
    return _file_js(prefix, b64, mime, name)


def upload_fetch_js(b64: str, mime: str, name: str, selector: str, url: str, field: str, extra: dict, method: str) -> str:
    prefix = f"""\tconst el = document.querySelector({json.dumps(selector)});
\tlet fieldName = {json.dumps(field)};
\tif (!fieldName && el && el.getAttribute("name")) fieldName = el.getAttribute("name");
\tif (!fieldName) fieldName = "file";
\tlet url = {json.dumps(url)};
\tif (!url && el && el.form) url = el.form.action;
\tif (!url) url = document.location.href;
\tconst fd = new FormData();
\tfd.append(fieldName, file);
\tconst extra = {json.dumps(extra)};
\tfor (const [k, v] of Object.entries(extra)) fd.append(k, v);
\tconst resp = await fetch(url, {{ method: {json.dumps(method)}, body: fd, credentials: "include" }});
\tconst body = await resp.text();
\treturn "fetch " + resp.status + " " + resp.statusText + " | " + url + " | field=" + fieldName + "\\n" + body.substring(0, 500);
"""
    return _file_js(prefix, b64, mime, name)
