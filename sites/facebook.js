(() => {
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const scrollFeed = async (n = 3) => {
		const feed = document.querySelector('div[role="feed"]') || document.querySelector('div[role="main"]');
		if (!feed) return JSON.stringify({ error: "no feed found", url: location.href });
		const seen = new Set();
		for (let i = 0; i < n; i++) {
			feed.querySelectorAll('div[role="article"]').forEach((a) => {
				const t = a.textContent && a.textContent.trim().slice(0, 100);
				if (t) seen.add(t);
			});
			feed.scrollBy(0, Math.round(feed.clientHeight * 0.8));
			await sleep(1500);
		}
		return JSON.stringify({ posts: seen.size, sample: Array.from(seen).slice(0, 5) });
	};
	const postText = async (limit = 5) => {
		const posts = document.querySelectorAll('div[role="article"]');
		const out = [];
		posts.forEach((p, i) => {
			if (i >= limit) return;
			out.push({ i, text: p.textContent && p.textContent.trim().slice(0, 400) });
		});
		return JSON.stringify({ count: posts.length, posts: out });
	};
	const whoami = () => {
		if (!document.title || !document.body) return "";
		const u = location.href;
		let pageId = null, slug = null;
		let m = u.match(/profile\.php\?id=(\d+)/);
		if (m) pageId = m[1];
		else {
			m = u.match(/^https?:\/\/[^/]+\/([^/?#]+)/);
			if (m && !/^(profile|groups|watch|marketplace|friends|notifications|settings|help|login|stories|reel|search)$/.test(m[1])) slug = m[1];
		}
		let feedProfile = null;
		for (const el of document.querySelectorAll("[aria-label]")) {
			const lm = (el.getAttribute("aria-label") || "").match(/^(.*)'in profili$/);
			if (lm) { feedProfile = lm[1]; break; }
		}
		return JSON.stringify({ slug, pageId, title: document.title.slice(0, 60), feedProfile });
	};

	window.__b97 = window.__b97 || {};
	window.__b97.fb = { scrollFeed, postText, whoami };
})();
