(() => {
	const S = (o) => JSON.stringify(o);
	const err = (msg) => S({ error: msg });
	const req = (n) => { try { const m = window.require && window.require(n); return m || null; } catch { return null; } };
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

	const stores = () => {
		const cc = req('WAWebChatCollection');
		const kc = req('WAWebContactCollection');
		const chats = cc && cc.ChatCollection && cc.ChatCollection._models;
		const contacts = kc && kc.ContactCollection && kc.ContactCollection._models;
		if (!chats || !contacts) return null;
		return { chats, contacts };
	};

	const waitReady = async (ms = 4000) => {
		const t0 = Date.now();
		while (Date.now() - t0 < ms) {
			const s = stores();
			if (s && s.chats.length) return s;
			await sleep(250);
		}
		return stores();
	};

	const ser = (x) => { try { return String(x && x._serialized !== undefined ? x._serialized : x); } catch { return ''; } };
	const jidOf = (id) => {
		const s = ser(id);
		if (/@/.test(s)) return s;
		return /^\d+$/.test(s) ? s + '@c.us' : s;
	};
	const meWid = () => { try { const u = req('WAWebUserPrefsMeUser'); return u ? String(u.getMaybeMeDevicePn() || '') : ''; } catch { return ''; } };

	const chatName = (c) => {
		try { return c.name || (c.contact && (c.contact.name || c.contact.pushname)) || ser(c.id) || ''; } catch { return ''; }
	};

	const chatSummary = (c) => {
		try {
			const models = c.msgs && c.msgs._models ? c.msgs._models : [];
			const last = models.length ? models[models.length - 1] : null;
			return { id: ser(c.id), name: chatName(c), kind: c.kind, unread: c.unreadCount, pin: !!c.pin, archived: !!c.archive, muted: c.muteExpiration > Date.now() / 1000, lastT: c.t, msgs: models.length, lastMsg: last ? ((last.body || '').slice(0, 80) || '[' + last.type + ']') : null };
		} catch { return { id: ser(c.id) }; }
	};

	const contactSummary = (c) => {
		try {
			return { id: ser(c.id), name: c.name || null, pushname: c.pushname || null, business: !!c.isBusiness, verifiedName: c.verifiedName || undefined, textStatus: (c.textStatusString || '').slice(0, 100) || undefined };
		} catch { return { id: ser(c.id) }; }
	};

	const snippet = (m) => {
		if (!m) return null;
		try {
			return { mid: ser(m.id), t: m.t, type: m.type, fromMe: !!m.fromMe, ack: m.ack, body: (m.body || '').slice(0, 300), caption: (m.caption || '').slice(0, 120) || undefined };
		} catch { return null; }
	};

	const findChat = async (chatId) => {
		const s = stores();
		const target = jidOf(chatId);
		if (s) {
			const hit = s.chats.find((c) => ser(c.id) === target);
			if (hit) return hit;
		}
		const F = req('WAWebFindChatAction');
		const W = req('WAWebWidFactory');
		if (F && W) {
			try { return await F.findExistingChat(W.createWid(target)); } catch {}
		}
		return null;
	};

	const msgsOf = async (chatId, limit) => {
		const c = await findChat(chatId);
		if (!c) return { error: 'no chat found for: ' + chatId };
		const models = c.msgs && c.msgs._models ? c.msgs._models : [];
		const out = models.slice(-limit).map(snippet).filter(Boolean);
		return { chat: chatName(c), id: ser(c.id), cached: models.length, returned: out.length, msgs: out, note: models.length < limit ? 'cached only — open chat once in UI for full history' : undefined };
	};

	const whoami = async () => {
		const s = await waitReady(4000);
		if (!s) return err('whatsapp not ready (window.require/collections missing)');
		return S({ me: meWid(), chats: s.chats.length, contacts: s.contacts.length });
	};

	const listChats = async (opts = {}) => {
		const s = await waitReady();
		if (!s) return err('whatsapp not ready');
		let list = s.chats.slice();
		if (!opts.includeArchived) list = list.filter((c) => !c.archive);
		if (opts.unreadOnly) list = list.filter((c) => c.unreadCount > 0);
		list.sort((a, b) => (b.t || 0) - (a.t || 0));
		const limit = opts.limit || 20;
		return S({ count: list.length, chats: list.slice(0, limit).map(chatSummary) });
	};

	const searchChats = async (query, limit = 10) => {
		const s = await waitReady();
		if (!s) return err('whatsapp not ready');
		const q = String(query || '').toLowerCase();
		const hits = s.chats.filter((c) => chatName(c).toLowerCase().includes(q)).sort((a, b) => (b.t || 0) - (a.t || 0));
		return S({ count: hits.length, chats: hits.slice(0, limit).map(chatSummary) });
	};

	const searchContacts = async (query, limit = 10) => {
		const s = await waitReady();
		if (!s) return err('whatsapp not ready');
		const q = String(query || '').toLowerCase();
		const hits = s.contacts.filter((c) => [c.name, c.pushname, ser(c.id)].join(' ').toLowerCase().includes(q));
		hits.sort((a, b) => (a.name || '').length - (b.name || '').length);
		return S({ count: hits.length, contacts: hits.slice(0, limit).map(contactSummary) });
	};

	const getContact = async (idOrName) => {
		const s = await waitReady();
		if (!s) return err('whatsapp not ready');
		const target = jidOf(idOrName);
		const q = String(idOrName || '').toLowerCase();
		let c = s.contacts.find((x) => ser(x.id) === target);
		if (!c) c = s.contacts.find((x) => (x.name || '').toLowerCase() === q || (x.pushname || '').toLowerCase() === q);
		if (!c) c = s.contacts.find((x) => ser(x.id).includes(q) || (x.name || '').toLowerCase().includes(q) || (x.pushname || '').toLowerCase().includes(q));
		return c ? S(contactSummary(c)) : err('contact not found: ' + idOrName);
	};

	const getChatMessages = async (chatId, limit = 20) => S(await msgsOf(chatId, limit));

	const getContactMessages = async (phoneOrId, limit = 20) => S(await msgsOf(phoneOrId, limit));

	const chatInfo = async (chatId) => {
		const c = await findChat(chatId);
		if (!c) return err('chat not found: ' + chatId);
		const base = chatSummary(c);
		try {
			const gm = c.groupMetadata;
			if (gm) {
				base.group = { subject: gm.subject, desc: (gm.desc || '').slice(0, 200) || undefined, creation: gm.creation, announce: !!gm.announce, restrict: !!gm.restrict, participants: gm.participants && gm.participants._models ? gm.participants._models.length : null };
			}
			base.hasOpened = !!c.hasOpened;
			base.canSend = c.canSend !== false;
		} catch {}
		return S(base);
	};

	const sentMsgFor = (c, body, tStart) => {
		try {
			const models = c.msgs && c.msgs._models ? c.msgs._models : [];
			for (let i = models.length - 1; i >= 0 && i >= models.length - 10; i--) {
				const m = models[i];
				if (m.fromMe && (m.body || '').trim() === body.trim() && (!tStart || (m.t || 0) >= tStart - 5)) return m;
			}
		} catch {}
		return null;
	};

	const waitForSent = async (c, body, ms, tStart) => {
		const t0 = Date.now();
		while (Date.now() - t0 < ms) {
			const m = sentMsgFor(c, body, tStart);
			if (m) return m;
			await sleep(250);
		}
		return null;
	};

	const openChatInUI = async (c) => {
		try { if (c.active) return true; } catch {}
		const uiClick = async (span) => {
			const r = span.getBoundingClientRect();
			const base = { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
			const xy = { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, screenX: r.x + r.width / 2, screenY: r.y + r.height / 2 };
			span.dispatchEvent(new PointerEvent('pointerdown', { ...base, ...xy }));
			span.dispatchEvent(new MouseEvent('mousedown', { ...base, ...xy }));
			span.dispatchEvent(new PointerEvent('pointerup', { ...base, ...xy, buttons: 0 }));
			span.dispatchEvent(new MouseEvent('mouseup', { ...base, ...xy, buttons: 0 }));
			span.dispatchEvent(new MouseEvent('click', { ...base, ...xy, buttons: 0 }));
		};
		const esc = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		const uiSearchAndOpen = async (query) => {
			const search = document.querySelector('input[data-tab="3"]');
			if (!search) return false;
			try {
				const allBtn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'All' && b.getAttribute('aria-pressed') === 'false');
				if (allBtn) { allBtn.click(); await sleep(400); }
			} catch {}
			search.focus();
			const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(search), 'value').set;
			setter.call(search, String(query));
			search.dispatchEvent(new Event('input', { bubbles: true }));
			await sleep(1200);
			const q = String(query).toLowerCase();
			const qDigits = q.replace(/\D+/g, '');
			const qWords = q.split(/\s+/).filter((w) => w.length > 2);
			const rank = (t) => {
				t = t.toLowerCase();
				let s = 0;
				const td = t.replace(/\D+/g, '');
				if (qDigits && td && (td.includes(qDigits) || qDigits.includes(td))) s += 3;
				if (qWords.length && qWords.every((w) => t.includes(w))) s += 4;
				else if (qWords.length && qWords.some((w) => t.includes(w))) s += 2;
				return s;
			};
			const spans = [...document.querySelectorAll('span[title]')].filter((el) => { const t = el.getAttribute('title') || ''; return t && !['All', 'Unread', 'Favorites', 'Groups'].includes(t) && t.length < 60; });
			const matched = spans.filter((el) => rank(el.getAttribute('title')) > 0).sort((a, b) => rank(b.getAttribute('title')) - rank(a.getAttribute('title')));
			const candidates = (matched.length ? matched : spans).slice(0, 4);
			for (const span of candidates) {
				uiClick(span);
				const t0 = Date.now();
				while (Date.now() - t0 < 2000) {
					try { if (c.active) return true; } catch {}
					await sleep(200);
				}
				esc();
				await sleep(400);
			}
			return false;
		};
		try {
			const name = chatName(c);
			if (name && await uiSearchAndOpen(name)) return true;
			const digits = ser(c.id).split('@')[0];
			if (/^\d+$/.test(digits) && await uiSearchAndOpen(digits)) return true;
		} catch {}
		return false;
	};

	const uiComposeSend = async (chatId, body) => {
		let c = await findChat(chatId);
		if (!c) return { error: 'no chat for: ' + chatId };
		const open = await openChatInUI(c);
		if (!open) return { error: 'could not open chat in UI (search/click failed)' };
		c = (await findChat(chatId)) || c;
		const box = [...document.querySelectorAll('div[contenteditable="true"]')].find((d) => d.getAttribute('data-tab') === '10' || /type a message/i.test(d.getAttribute('aria-label') || ''));
		if (!box) return { error: 'compose box not found' };
		box.focus();
		try { if (box.textContent && box.textContent.length) { document.execCommand('selectAll', false, null); document.execCommand('delete', false, null); } } catch {}
		const lines = body.replace(/\n+$/, '').split('\n');
		for (let i = 0; i < lines.length; i++) {
			document.execCommand('insertText', false, lines[i]);
			if (i < lines.length - 1) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, shiftKey: true, bubbles: true }));
		}
		await sleep(400);
		const tStart = Math.floor(Date.now() / 1000);
		box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
		let m = await waitForSent(c, body, 3000, tStart);
		if (!m) {
			const cc = req('WAWebChatCollection');
			const all = cc && cc.ChatCollection ? cc.ChatCollection._models : [];
			const t0 = Date.now();
			while (!m && Date.now() - t0 < 1500) {
				for (const ch of all) { const mm = sentMsgFor(ch, body, tStart); if (mm) { m = mm; break; } }
				if (!m) await sleep(300);
			}
		}
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		return m ? { sent: true, ack: m.ack, mid: ser(m.id) } : { error: 'message not confirmed in chat after send' };
	};

	const sendMessage = async (chatId, text, opts = {}) => {
		if (!text) return err('empty text');
		if (!stores()) return err('whatsapp not ready');
		const c = await findChat(chatId);
		if (!c) return err('no chat for: ' + chatId + ' (open it once in UI first)');
		let sendable = true;
		try { sendable = typeof c.canSend === 'function' ? !!c.canSend() : c.canSend !== false; } catch {}
		if (!sendable) return err('chat not sendable (read-only)');
		const body = String(text);
		if (opts.dryRun) {
			const MsgKey = req('WAWebMsgKey');
			const key = MsgKey ? await MsgKey.newId(c.id) : null;
			return S({ dryRun: true, to: ser(c.id), body: body.slice(0, 80), keyId: key ? ser(key) : null });
		}
		const MsgKey = req('WAWebMsgKey');
		const Wid = req('WAWebWidFactory');
		const Send = req('WAWebSendMsgChatAction');
		const me = meWid();
		if (MsgKey && Wid && Send && me) {
			try {
				const key = await MsgKey.newId(c.id);
				const msg = { id: key, ack: 0, body, from: Wid.createWid(me), to: c.id, local: true, self: 'out', t: Math.floor(Date.now() / 1000), isNewMsg: true, type: 'chat', multicast: false, urlText: null, ctr: 0, kicNotified: false, unreadCount: 0, star: 0, loc: '', participial: false, mentionedJid: [], footer: null, clearMedia: false, lastStickerSentTs: 0, mediaData: null };
				Send.addAndSendMsgToChat(c, msg);
				const m = await waitForSent(c, body, 1500);
				if (m) return S({ sent: true, method: 'internal', to: ser(c.id), ack: m.ack, mid: ser(m.id) });
			} catch {}
		}
		const ui = await uiComposeSend(chatId, body);
		if (ui.error) return err('send failed: ' + ui.error);
		return S({ sent: true, method: 'ui-compose', to: ser(c.id), ack: ui.ack, mid: ui.mid, note: 'chat was opened in UI (marks chat as read)' });
	};

	window.__b97 = window.__b97 || {};
	window.__b97.wa = { whoami, listChats, searchChats, searchContacts, getContact, getChatMessages, getContactMessages, chatInfo, sendMessage };
})();
