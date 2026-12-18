(() => {
	window.__b97 = window.__b97 || {};
	window.__b97.detect = () => {
		const r = { components: [], cookieBanner: false, cookieButton: null };
		const rs = document.querySelector('[class*="react-select"], [class*=" css-"][class*="-control"]');
		if (rs || document.querySelector('input[id^="react-select"]')) {
			r.components.push({ name: 'react-select', desc: 'Greenhouse/Wellfound combobox dropdowns' });
		}
		const mui = document.querySelector('.MuiSelect-root, [class*="MuiSelect-select"], [class*="MuiAutocomplete"]');
		if (mui) {
			r.components.push({ name: 'mui-select', desc: 'Material UI select/autocomplete' });
		}
		const vue = document.querySelector('[data-test="multiselect-toggle"], .kds-select-box, [data-test="kds-select-box"]');
		if (vue) {
			r.components.push({ name: 'vue-kds-select', desc: 'Vue kds-select-box (kariyer.net)' });
		}
		const ts = document.querySelector('.tomselected, .ts-wrapper, .tomselect');
		if (ts) {
			r.components.push({ name: 'tom-select', desc: 'TomSelect dropdown (ai-jobs.net)' });
		}
		const vueApp = document.querySelector('#app')?.__vue__ || document.querySelector('#app')?.__vue_app__;
		if (vueApp) {
			r.framework = 'vue';
		}
		if (window.__NUXT__) {
			r.framework = 'nuxt';
		}
		if (window.__NEXT_DATA__) {
			r.framework = 'next';
		}
		const cookieSelectors = [
			'#onetrust-banner', '#onetrust-accept-btn-handler',
			'#CybotCookiebotDialog', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
			'[class*="cookie-banner" i]', '[id*="cookie-banner" i]',
			'[class*="cookie-consent" i]', '[id*="cookie-consent" i]',
			'[class*="cookie-notice" i]', '[id*="cookie-notice" i]',
			'[class*="cc-banner" i]', '[class*="consent-banner" i]',
			'[class*="cookie-popup" i]', '[class*="CookiePopup" i]',
		];
		for (const sel of cookieSelectors) {
			const el = document.querySelector(sel);
			if (el) {
				r.cookieBanner = true;
				break;
			}
		}
		const acceptPatterns = /^(accept all|accept|acceptera|agree|got it|alle akzeptieren|tout accepter|accepter tout|ok,|ok$|allow all|godkänn|allow cookies|i agree|alles akzeptieren)/i;
		const allButtons = document.querySelectorAll('button, a, [role="button"]');
		for (const btn of allButtons) {
			if (!btn.offsetParent) continue;
			const t = btn.textContent?.trim();
			if (t && acceptPatterns.test(t)) {
				r.cookieButton = {
					text: t.substring(0, 50),
					selector: btn.id ? `#${btn.id}` : null,
					tag: btn.tagName,
				};
				break;
			}
		}
		const modal = document.querySelector('[role="dialog"][open], .modal.show, .modal[style*="block"], [class*="modal"][class*="open"], [class*="overlay"][class*="active"]');
		if (modal) {
			r.modal = { visible: true };
		}
		return JSON.stringify(r, null, 2);
	};
})();
