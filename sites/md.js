(function () {
	if (window.__b97 && window.__b97.md) return;
	var Jstr = JSON.stringify, S9 = String, N9 = Number, now = Date.now, Mmax = Math.max, URLc = URL, loc = window.location, pint = parseInt;
	var MAX_DEPTH = 200, SCORE_BUDGET = 15000, RENDER_BUDGET = 30000, DEADLINE = 250, MIN_CAP = 256, MARKER = 16, DEF_CAP = 100000, MAX_CLIMB = 5, MIN_TEXT = 1500, MIN_P = 3;
	var META_SKIP = {SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, SVG: 1};
	var MED_SKIP = {IFRAME: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1, OBJECT: 1, EMBED: 1, DIALOG: 1};
	var INLINE = {A: 1, ABBR: 1, B: 1, BDI: 1, BDO: 1, BR: 1, BUTTON: 1, CITE: 1, CODE: 1, DATA: 1, DFN: 1, EM: 1, I: 1, IMG: 1, KBD: 1, LABEL: 1, MARK: 1, Q: 1, S: 1, SAMP: 1, SMALL: 1, SPAN: 1, STRONG: 1, SUB: 1, SUP: 1, TIME: 1, U: 1, VAR: 1, WBR: 1, OUTPUT: 1};
	var MARKS = {STRONG: '**', B: '**', EM: '*', I: '*', DEL: '~~', S: '~~'};
	var CHROME_TAG = {NAV: 1, ASIDE: 1, FOOTER: 1, HEADER: 1};
	var CHROME_ROLE = {navigation: 1, banner: 1, complementary: 1, contentinfo: 1, search: 1, form: 1};
	var BLOCK_Q = 'div,p,ul,ol,table,blockquote,pre,h1,h2,h3,h4,h5,h6,section,article,header,footer,nav,aside,main,form,figure,dl,hr,details,fieldset';
	var CAND_SEL = ['article', 'main', '[role=main]', '#content', '#main', '.post-content', '.entry-content', '.article-body', '.markdown-body', '[itemprop=articleBody]'];
	var CAP = {}, last = {sel: null, reason: 'idle', coverage: null}, S = null;
	function room() { return S.cap - MARKER - S.reserved - S.preLen - S.chars; }
	function baseEmit(line) {
		if (!S.force && line.length + 1 > room()) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; }
		S.buf += line + '\n'; S.chars += line.length + 1;
		if (line) S.lastLine = line;
	}
	function tick() {
		S.visited++;
		if (S.visited > RENDER_BUDGET) { S.trunc.nodes = 1; setCut(S.blockNode); throw CAP; }
		if ((S.visited & 511) === 0 && now() - S.t0 > DEADLINE) { S.trunc.time = 1; setCut(S.blockNode); throw CAP; }
	}
	function nthOfType(el) { var i = 1, p = el.previousElementSibling; while (p) { if (p.tagName === el.tagName) i++; p = p.previousElementSibling; } return i; }
	function escId(id) { if (window.CSS && CSS.escape) { try { return CSS.escape(id); } catch (e) {} } return S9(id).replace(/([^\w-])/g, '\\$1'); }
	function uniq(sel) { try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; } }
	function cutSelector(el) {
		try {
			if (!el || el.nodeType !== 1) return null;
			var path = [], n = el, hops = 0;
			while (n && n.nodeType === 1 && hops < 12 && n !== document.documentElement) {
				if (n.id) { path[path.length] = '#' + escId(n.id); var s1 = joinPath(path); if (uniq(s1)) return s1; break; }
				path[path.length] = n.tagName.toLowerCase() + ':nth-of-type(' + nthOfType(n) + ')';
				var s2 = joinPath(path);
				if (uniq(s2)) return s2;
				n = n.parentElement; hops++;
			}
			return null;
		} catch (e) { return null; }
	}
	function setCut(el) {
		if (S.cut || !el || el.nodeType !== 1) return;
		var n = el, hops = 0;
		while (n && hops < 8 && !n.nextElementSibling && n.parentElement && n.parentElement !== document.body) { n = n.parentElement; hops++; }
		var s = cutSelector(n);
		if (s) S.cut = s;
	}
	function safeSlice(s, n) {
		if (n <= 0) return '';
		if (n >= s.length) return s;
		var c = s.charCodeAt(n - 1), d = s.charCodeAt(n);
		if (c >= 0xD800 && c <= 0xDBFF && d >= 0xDC00 && d <= 0xDFFF) n--;
		return s.slice(0, n);
	}
	function absUrl(u) { if (!u) return null; try { return new URLc(S9(u), document.baseURI).href; } catch (e) { return null; } }
	function escUrl(u) { return u.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29'); }
	function isHidden(nd) {
		if (S.inDetails) return false;
		var h = nd.getAttribute('hidden');
		if (h !== null && h !== 'until-found') return true;
		if (nd.getAttribute('aria-hidden') === 'true') return true;
		var st = (nd.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
		if (st.indexOf('display:none') >= 0 || st.indexOf('visibility:hidden') >= 0) return true;
		if (nd.checkVisibility) { try { return !nd.checkVisibility({checkOpacity: true, checkVisibilityCSS: true, visibilityProperty: true}); } catch (e) { return false; } }
		return false;
	}
	function isInlineEl(nd) {
		if (!INLINE[nd.tagName]) return false;
		if (!nd.firstElementChild) return true;
		try { return !nd.querySelector(BLOCK_Q); } catch (e) { return true; }
	}
	function chromeSkip(nd, tag) {
		var t = collapseWs(nd.textContent || '').replace(/^ | $/g, '');
		if (!t) return true;
		var links = nd.querySelectorAll('a'), lc = 0;
		for (var i = 0; i < links.length; i++) lc += collapseWs(links[i].textContent || '').replace(/^ | $/g, '').length;
		if (lc / t.length > 0.5) return true;
		return (tag === 'ASIDE' || tag === 'FOOTER') && t.length < 40 && !nd.querySelector('h1,h2,h3,h4,h5,h6,p');
	}
	function joinPath(path) { var s = ''; for (var i = path.length - 1; i >= 0; i--) { if (i !== path.length - 1) s += ' > '; s += path[i]; } return s; }
	function joinArr(a, sep) { var s = ''; for (var i = 0; i < a.length; i++) { if (i) s += sep; s += a[i]; } return s; }
	function collapseWs(s) { return s.replace(/\s+/g, ' '); }
	function escLabel(s) { return s.replace(/\]/g, '\\]'); }
	function aInline(nd) {
		var label = collapseWs(renderInline(nd.childNodes)).trim();
		var abs = absUrl(nd.getAttribute('href'));
		if (!abs || !/^https?:/i.test(abs)) return label;
		var u = null;
		try { u = new URLc(abs); } catch (e) {}
		if (u && u.origin === loc.origin && u.pathname === loc.pathname && u.search === loc.search && u.hash) return label;
		if (!label) return escUrl(abs);
		return '[' + escLabel(label) + '](' + escUrl(abs) + ')';
	}
	function imgMd(nd) {
		var src = nd.getAttribute('data-src') || nd.getAttribute('data-original') || nd.currentSrc || nd.getAttribute('src') || '';
		if (!src || nd.getAttribute('alt') === '') return '';
		var w = N9(nd.getAttribute('width')), h = N9(nd.getAttribute('height'));
		if ((w && w <= 2) || (h && h <= 2)) return '';
		var abs = absUrl(src);
		if (!abs || !/^https?:/i.test(abs)) return '';
		return '![' + escLabel(nd.getAttribute('alt') || '') + '](' + escUrl(abs) + ')';
	}
	function buttonMd(nd) {
		var p = nd.parentElement, hops = 0;
		while (p && hops < 8) { var t = p.tagName; if (t === 'SUMMARY' || t === 'LABEL' || /^H[1-6]$/.test(t)) return collapseWs(renderInline(nd.childNodes)).trim(); p = p.parentElement; hops++; }
		var txt = (nd.textContent || '').trim(), words = txt ? txt.split(/\s+/).length : 0;
		if (words <= 3) { S.omitted.chrome++; return ''; }
		return collapseWs(renderInline(nd.childNodes)).trim();
	}
	function inlineCode(nd) {
		var c = collapseWs(nd.textContent).trim();
		if (!c) return '';
		var m = c.match(/`+/g), run = 0;
		if (m) for (var i = 0; i < m.length; i++) if (m[i].length > run) run = m[i].length;
		var f = ''; for (var j = 0; j < run + 1; j++) f += '`';
		if (c.charAt(0) === '`' || c.charAt(c.length - 1) === '`') return f + ' ' + c + ' ' + f;
		return f + c + f;
	}
	function inlineEl(nd) {
		var tag = nd.tagName;
		if (META_SKIP[tag] || MED_SKIP[tag]) return '';
		if (tag === 'BR') return '\n';
		if (tag === 'A') return aInline(nd);
		if (tag === 'IMG') return imgMd(nd);
		if (tag === 'WBR') return '';
		if (tag === 'CODE') return inlineCode(nd);
		if (MARKS[tag]) { var inner = renderInline(nd.childNodes).replace(/^\s+|\s+$/g, ''); return inner ? MARKS[tag] + inner + MARKS[tag] : ''; }
		if (tag === 'BUTTON') return buttonMd(nd);
		if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { S.omitted.formControls++; return ''; }
		return renderInline(nd.childNodes);
	}
	function renderInline(nodes) {
		var s = '';
		for (var i = 0; i < nodes.length; i++) { var nd = nodes[i]; if (nd.nodeType === 3) s += collapseWs(nd.nodeValue); else if (nd.nodeType === 1) s += inlineEl(nd); }
		return s;
	}
	function escapeStart(p) { if (/^[#>*+\-]/.test(p)) return '\\' + p; if (/^\d+[.)]( |$)/.test(p)) return '\\' + p; return p; }
	function emitFrag(p, out) {
		var avail = room();
		if (p.length + 1 <= avail) { out(p); return; }
		if (avail < 2) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; }
		var i = p.lastIndexOf(' ', avail - 1);
		var frag = i > 0 ? safeSlice(p, i) : safeSlice(p, avail - 1);
		if (!frag) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; }
		S.trunc.cap = 1;
		out(frag); setCut(S.blockNode);
		throw CAP;
	}
	function flushRun(run, out) {
		var text = renderInline(run);
		if (!text || !text.replace(/\s/g, '')) return;
		var parts = text.split('\n');
		for (var i = 0; i < parts.length; i++) {
			var p = escapeStart(parts[i].replace(/^\s+|\s+$/g, ''));
			if (!p) continue;
			if (p === S.lastLine && p.charAt(0) === '!' && p.charAt(1) === '[') continue;
			emitFrag(p, out);
		}
	}
	function renderList(list, out, depth) {
		var ordered = list.tagName === 'OL', num = ordered ? (pint(list.getAttribute('start'), 10) || 1) : 1;
		for (var c = list.firstElementChild; c; c = c.nextElementSibling) {
			tick();
			if (c.tagName !== 'LI') continue;
			S.blockNode = c;
			var marker = ordered ? num + '. ' : '- ';
			var v = ordered ? pint(c.getAttribute('value'), 10) : NaN;
			if (v === v) marker = v + '. ';
			num++;
			var used = false;
			var liOut = function (line) { if (!line) { out(''); return; } if (used) out('  ' + line); else { used = true; out(marker + line); } };
			S.preLen += marker.length;
			try { renderBlocks(c, liOut, depth + 1); } finally { S.preLen -= marker.length; }
			if (!used) out(marker.replace(/\s+$/, ''));
		}
	}
	function cellText(cell) { return collapseWs(renderInline(cell.childNodes).replace(/\n/g, ' ')).trim().replace(/\|/g, '\\|'); }
	function renderTable(table, out, depth) {
		var layout = table.getAttribute('role') === 'presentation' || !table.querySelector('th') || table.querySelector(BLOCK_Q);
		if (layout) { var cs = table.querySelectorAll('td,th'); for (var q = 0; q < cs.length; q++) { tick(); S.blockNode = cs[q]; renderBlocks(cs[q], out, depth + 1); } return; }
		var rows = table.querySelectorAll('tr'), grid = [], headIdx = -1, theadFirst = table.tHead && table.tHead.rows[0];
		for (var i = 0; i < rows.length; i++) {
			tick();
			var tr = rows[i], arr = [];
			for (var c = tr.firstElementChild; c; c = c.nextElementSibling) { var tg = c.tagName; if (tg === 'TD' || tg === 'TH') arr[arr.length] = cellText(c); }
			if (theadFirst && tr === theadFirst) headIdx = i;
			grid[grid.length] = arr;
		}
		if (!grid.length) return;
		if (headIdx < 0 && rows[0]) {
			var ok = !!rows[0].firstElementChild;
			for (c = rows[0].firstElementChild; c; c = c.nextElementSibling) if (c.tagName !== 'TH') { ok = false; break; }
			if (ok) headIdx = 0;
		}
		var cols = 1;
		for (i = 0; i < grid.length; i++) if (grid[i].length > cols) cols = grid[i].length;
		for (i = 0; i < grid.length; i++) while (grid[i].length < cols) grid[i][grid[i].length] = '';
		var head = [];
		if (headIdx >= 0) head = grid[headIdx]; else for (i = 0; i < cols; i++) head[head.length] = '';
		var dash = []; for (i = 0; i < cols; i++) dash[dash.length] = '---';
		out('| ' + joinArr(head, ' | ') + ' |');
		out('| ' + joinArr(dash, ' | ') + ' |');
		var total = grid.length - (headIdx >= 0 ? 1 : 0), emitted = 0;
		try {
			for (i = 0; i < grid.length; i++) {
				if (i === headIdx) continue;
				tick();
				S.blockNode = rows[i];
				var line = '| ' + joinArr(grid[i], ' | ') + ' |';
				if (line.length + 1 > room()) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; }
				out(line); emitted++;
			}
		} catch (e) {
			if (e !== CAP) throw e;
			var rem = total - emitted;
			if (rem > 0) { var m2 = '[... ' + rem + ' rows omitted]'; if (m2.length + 1 <= room()) out(m2); }
			throw CAP;
		}
	}
	function codeLang(pre) {
		var scope = pre.querySelector('code') || pre, lang = scope.getAttribute('data-lang');
		if (lang) return lang;
		var cl = (scope.getAttribute('class') || '').split(/\s+/);
		for (var i = 0; i < cl.length; i++) { var m = /^(?:language|lang)-([A-Za-z0-9_+-]+)$/.exec(cl[i]); if (m) return m[1]; }
		return '';
	}
	function collectPre(pre) {
		var s = '';
		(function walk(n) { for (var i = 0; i < n.childNodes.length; i++) { var c = n.childNodes[i]; if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1) { if (c.tagName === 'BR') { s += '\n'; continue; } if (META_SKIP[c.tagName]) continue; var block = !INLINE[c.tagName]; walk(c); if (block) s += '\n'; } } })(pre);
		return s;
	}
	function renderPre(pre, out, depth) {
		tick();
		S.blockNode = pre;
		var raw = collectPre(pre).replace(/\r\n?/g, '\n').split('\n'), lines = [], i;
		for (i = 0; i < raw.length; i++) raw[i] = raw[i].replace(/[ \t]+$/, '');
		var a = 0, b = raw.length - 1;
		while (a <= b && !raw[a]) a++;
		while (b >= a && !raw[b]) b--;
		for (i = a; i <= b; i++) lines[lines.length] = raw[i];
		if (!lines.length) return;
		var m = joinArr(lines, '\n').match(/`+/g), run = 0;
		if (m) for (i = 0; i < m.length; i++) if (m[i].length > run) run = m[i].length;
		var fence = ''; for (i = 0; i < Mmax(3, run + 1); i++) fence += '`';
		out(fence + codeLang(pre));
		S.reserved += fence.length + 1;
		var over = false;
		try {
			for (i = 0; i < lines.length; i++) {
				var L = lines[i], avail = room();
				if (L.length + 1 > avail) {
					if (avail < 2) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; }
					out(safeSlice(L, avail - 1)); S.trunc.cap = 1; setCut(S.blockNode); over = true;
					throw CAP;
				}
				out(L);
			}
		} catch (e) {
			if (e !== CAP) throw e;
			if (S.chars + fence.length + 1 <= S.cap - MARKER) { S.force = true; try { out(fence); } finally { S.force = false; } }
			over = true;
		}
		S.reserved -= fence.length + 1;
		if (over) throw CAP;
		out(fence);
	}
	function renderDL(dl, out, depth) {
		for (var c = dl.firstElementChild; c; c = c.nextElementSibling) {
			tick();
			S.blockNode = c;
			var tg = c.tagName;
			if (tg === 'DT') { var t = collapseWs(renderInline(c.childNodes)).trim(); if (t) emitFrag('**' + t + '**', out); }
			else if (tg === 'DD') { if (c.querySelector(BLOCK_Q)) renderBlocks(c, out, depth + 1); else flushRun([c], out); }
		}
	}
	function renderBlockEl(nd, out, depth) {
		tick();
		S.blockNode = nd;
		var tag = nd.tagName;
		if (META_SKIP[tag]) return;
		if (MED_SKIP[tag]) {
			if (tag === 'IFRAME') { S.omitted.iframe++; var s = absUrl(nd.getAttribute('src')); if (s && /^https?:/i.test(s)) emitFrag('[iframe: ' + s + ']', out); }
			else if (tag === 'DIALOG') { S.omitted.chrome++; S.omitted.chromeChars += (nd.textContent || '').length; }
			else S.omitted.media++;
			return;
		}
		var uf = nd.getAttribute('hidden') === 'until-found';
		if (!uf && !(S.exempt && nd === S.root) && isHidden(nd)) { S.omitted.hidden++; return; }
		if (nd.shadowRoot) { S.omitted.shadow++; return; }
		if (tag === 'DETAILS' || uf) { S.inDetails++; try { renderBlocks(nd, out, depth + 1); } finally { S.inDetails--; } return; }
		if (tag === 'SUMMARY') { var st = collapseWs(renderInline(nd.childNodes)).trim(); if (st) emitFrag('**▸ ' + st + ' **', out); return; }
		var role = nd.getAttribute('role') || '';
		if (role === 'dialog' || role === 'alertdialog' || nd.getAttribute('aria-modal') === 'true') { S.omitted.chrome++; S.omitted.chromeChars += (nd.textContent || '').length; return; }
		if (CHROME_TAG[tag] || CHROME_ROLE[role]) {
			if (chromeSkip(nd, tag)) { S.omitted.chrome++; S.omitted.chromeChars += (nd.textContent || '').length; return; }
			renderBlocks(nd, out, depth + 1);
			return;
		}
		var hm = /^H([1-6])$/.exec(tag);
		if (hm) { var ht = collapseWs(renderInline(nd.childNodes)).trim(); if (ht) { var hl = ''; for (var i = 0; i < N9(hm[1]); i++) hl += '#'; emitFrag(hl + ' ' + ht, out); } return; }
		if (tag === 'P') { flushRun([nd], out); return; }
		if (tag === 'UL' || tag === 'OL') { renderList(nd, out, depth); return; }
		if (tag === 'TABLE') { renderTable(nd, out, depth); return; }
		if (tag === 'PRE') { renderPre(nd, out, depth); return; }
		if (tag === 'BLOCKQUOTE') { S.preLen += 2; try { renderBlocks(nd, function (line) { out(line ? '> ' + line : '>'); }, depth + 1); } finally { S.preLen -= 2; } return; }
		if (tag === 'HR') { emitFrag('---', out); return; }
		if (tag === 'FIGCAPTION') { var ft = collapseWs(renderInline(nd.childNodes)).trim(); if (ft) emitFrag('*' + ft + '*', out); return; }
		if (tag === 'DL') { renderDL(nd, out, depth); return; }
		if (tag === 'FIGURE') { renderBlocks(nd, out, depth + 1); return; }
		if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { S.omitted.formControls++; return; }
		if (tag === 'BUTTON') { var bt = buttonMd(nd); if (bt) emitFrag(bt, out); return; }
		if (tag === 'A') { renderBlocks(nd, out, depth + 1); var au = absUrl(nd.getAttribute('href')); if (au && /^https?:/i.test(au)) emitFrag(escUrl(au), out); return; }
		renderBlocks(nd, out, depth + 1);
	}
	function renderBlocks(el, out, depth) {
		if (depth > MAX_DEPTH) { S.trunc.depth = 1; setCut(el); var t = collapseWs(el.textContent || '').trim(); if (t) emitFrag(safeSlice(t, 2000), out); return; }
		var run = [], sawBlock = false, kids = el.childNodes;
		function flush() { if (run.length) { flushRun(run, out); run = []; } }
		for (var i = 0; i < kids.length; i++) {
			var nd = kids[i], nt = nd.nodeType;
			if (nt === 3) { run[run.length] = nd; continue; }
			if (nt !== 1) continue;
			if (isInlineEl(nd)) { run[run.length] = nd; continue; }
			flush();
			if (sawBlock) { if (1 > room()) { S.trunc.cap = 1; setCut(S.blockNode); throw CAP; } out(''); }
			sawBlock = true;
			renderBlockEl(nd, out, depth);
		}
		flush();
	}
	function scoreEl(el) {
		var r = {text: 0, link: 0, p: 0, h: 0, nav: 0, clip: false};
		(function walk(n, depth) {
			if (depth > MAX_DEPTH) { r.clip = true; return; }
			for (var i = 0; i < n.childNodes.length; i++) {
				var c = n.childNodes[i];
				if (c.nodeType === 3) { r.text += c.nodeValue.length; continue; }
				if (c.nodeType !== 1) continue;
				if (S.scoreV > SCORE_BUDGET) { r.clip = true; S.trunc.scoring = 1; return; }
				S.scoreV++;
				var tg = c.tagName;
				if (META_SKIP[tg]) continue;
				if (tg === 'P') r.p++;
				if (/^H[1-6]$/.test(tg)) r.h++;
				if (tg === 'A') { var t = (c.textContent || '').length; r.text += t; r.link += t; continue; }
				if (tg === 'LI') for (var k = c.firstElementChild; k; k = k.nextElementSibling) if (k.tagName === 'A') { r.nav++; break; }
				walk(c, depth + 1);
				if (r.clip) return;
			}
		})(el, 0);
		return r;
	}
	function mkCand(el, sel, r) { var sc = r.text * (1 - r.link / Mmax(1, r.text)) + 25 * r.p + 50 * r.h - 20 * r.nav; return {el: el, sel: sel, score: sc, T: r.text >= MIN_TEXT && r.p >= MIN_P, r: r}; }
	function selectRoot() {
		var body = document.body;
		S.scoreV = 0;
		var bodyR = scoreEl(body), bodyC = mkCand(body, 'body', bodyR), seen = [], cands = [];
		for (var i = 0; i < CAND_SEL.length; i++) {
			var els;
			try { els = document.querySelectorAll(CAND_SEL[i]); } catch (e) { continue; }
			for (var j = 0; j < els.length; j++) {
				var have = false;
				for (var k = 0; k < seen.length; k++) if (seen[k] === els[j]) { have = true; break; }
				if (!have) { seen[seen.length] = els[j]; cands[cands.length] = {el: els[j], sel: CAND_SEL[i]}; }
			}
		}
		var scored = [], best = null;
		for (i = 0; i < cands.length; i++) { var c = mkCand(cands[i].el, cands[i].sel, scoreEl(cands[i].el)); scored[scored.length] = c; if (!best || c.score > best.score) best = c; }
		var prev = null, chosen = null, all = [];
		for (i = 0; i < scored.length; i++) all[i] = scored[i];
		all[scored.length] = bodyC;
		for (i = 0; i < all.length; i++) { var x = all[i]; if (x.T && (!prev || x.score >= 2 * prev.score)) chosen = x; prev = x; }
		var reason = 'scored';
		if (!chosen) { chosen = best && best.score > bodyC.score ? best : bodyC; reason = 'fallback-highest'; }
		var cov = chosen.r.text / Mmax(1, bodyR.text), climbs = 0;
		while (cov < 0.5 && climbs < MAX_CLIMB && chosen.el !== body && chosen.el.parentElement && chosen.el.parentElement !== document.documentElement) {
			chosen = mkCand(chosen.el.parentElement, chosen.sel, scoreEl(chosen.el.parentElement));
			cov = chosen.r.text / Mmax(1, bodyR.text);
			climbs++;
		}
		return {el: chosen.el, sel: chosen.sel, coverage: cov, reason: reason + (climbs ? ' climbed×' + climbs : '')};
	}
	function finish() {
		var text = S.buf.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+$/gm, '').replace(/^\s+|\s+$/g, '');
		var reasons = [], order = ['cap', 'nodes', 'time', 'depth', 'scoring'];
		for (var i = 0; i < order.length; i++) if (S.trunc[order[i]]) reasons[reasons.length] = order[i];
		return Jstr({title: document.title || '', url: loc.href, md: text, chars: text.length, truncated: reasons.length > 0, truncReasons: reasons, cut: S.cut, omitted: S.omitted, root: S.rootInfo});
	}
	function err(kind) { return Jstr({error: kind, message: kind === 'ESELECTOR' ? 'selector invalid or no match in body' : 'extraction failed'}); }
	function md(sel, maxChars) {
		try {
			var cap = N9(maxChars);
			S = {buf: '', chars: 0, cap: cap >= MIN_CAP ? cap : DEF_CAP, reserved: 0, preLen: 0, visited: 0, scoreV: 0, t0: now(), trunc: {}, cut: null, omitted: {chrome: 0, chromeChars: 0, hidden: 0, iframe: 0, media: 0, shadow: 0, formControls: 0}, blockNode: null, force: false, inDetails: 0, root: null, exempt: false, lastLine: '', rootInfo: {sel: null, reason: 'empty', coverage: null}};
			if (!document.body) { last = S.rootInfo; return finish(); }
			var rootEl, rootSel, reason, coverage;
			if (sel != null) {
				var el = null;
				try { el = document.querySelector(S9(sel)); } catch (e) { return err('ESELECTOR'); }
				if (!el || el === document.documentElement) return err('ESELECTOR');
				rootEl = el; rootSel = S9(sel);
				reason = isHidden(el) ? 'forced (hidden)' : 'forced';
				coverage = null;
				S.root = el;
				S.exempt = true;
			} else {
				var picked = selectRoot();
				rootEl = picked.el; rootSel = picked.sel; reason = picked.reason; coverage = picked.coverage;
				S.root = rootEl;
			}
			S.rootInfo = {sel: rootSel, reason: reason, coverage: coverage};
			last = S.rootInfo;
			renderBlocks(rootEl, baseEmit, 0);
			if (sel != null && !S.cut && rootEl.nextElementSibling) { var cs = cutSelector(rootEl.nextElementSibling); if (cs) S.cut = cs; }
			return finish();
		} catch (e) {
			if (e !== CAP) return err('EINTERNAL');
			try { return finish(); } catch (e2) { return err('EINTERNAL'); }
		}
	}
	md.root = function () { return Jstr(last); };
	window.__b97.md = md;
})();
