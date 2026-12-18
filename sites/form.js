(() => {
	const reactSelectList = () => {
		const controls = document.querySelectorAll('[class*="react-select"] [class*="-control"], [class*=" css-"][class*="-control"]');
		if (!controls.length) {
			const inputs = document.querySelectorAll('input[id^="react-select"]');
			return Array.from(inputs).map((inp, i) => {
				const label = inp.closest('label')?.textContent?.trim()?.substring(0, 60) || inp.id;
				return { index: i, id: inp.id, label };
			});
		}
		return Array.from(controls).map((ctrl, i) => {
			const container = ctrl.closest('[class*="react-select"]') || ctrl.parentElement;
			const label = container?.previousElementSibling?.textContent?.trim()?.substring(0, 60)
				|| container?.closest('.form-field, .field, [class*="formGroup"]')?.querySelector('label')?.textContent?.trim()?.substring(0, 60)
				|| `react-select-${i}`;
			const input = ctrl.querySelector('input');
			return { index: i, id: input?.id, label };
		});
	};
	const reactSelectFill = async (labelOrIndex, value) => {
		let input;
		if (typeof labelOrIndex === 'number') {
			const inputs = document.querySelectorAll('input[id^="react-select"]');
			input = inputs[labelOrIndex];
		} else {
			input = document.getElementById(labelOrIndex)
				|| document.querySelector(`input[aria-label="${labelOrIndex}"]`);
			if (!input) {
				const controls = document.querySelectorAll('[class*="react-select"] [class*="-control"], [class*=" css-"][class*="-control"]');
				for (const ctrl of controls) {
					const container = ctrl.closest('[class*="react-select"]') || ctrl.parentElement;
					const lbl = container?.previousElementSibling?.textContent?.trim()
						|| container?.closest('.form-field, .field, [class*="formGroup"]')?.querySelector('label')?.textContent?.trim()
						|| '';
					if (lbl.toLowerCase().includes(labelOrIndex.toLowerCase())) {
						input = ctrl.querySelector('input');
						break;
					}
				}
			}
		}
		if (!input) return JSON.stringify({ error: 'React Select input not found', labelOrIndex });
		const control = input.closest('[class*="-control"]');
		control?.click();
		input.focus();
		const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
		nativeInputValueSetter.call(input, '');
		input.dispatchEvent(new Event('input', { bubbles: true }));
		nativeInputValueSetter.call(input, value);
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await new Promise(r => setTimeout(r, 500));
		const options = document.querySelectorAll('[class*="-option"], [class*="-menu"] [id]');
		let clicked = false;
		for (const opt of options) {
			if (opt.textContent?.trim().toLowerCase().includes(value.toLowerCase())) {
				opt.click();
				clicked = true;
				break;
			}
		}
		if (!clicked) {
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
			await new Promise(r => setTimeout(r, 200));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
		}
		return JSON.stringify({ success: clicked, value, labelOrIndex });
	};
	const vueSelectList = () => {
		const selects = document.querySelectorAll('[data-test="kds-select-box"], .kds-select-box');
		if (selects.length) {
			return Array.from(selects).map((sel, i) => {
				const container = sel.closest('[class*="question"]') || sel.parentElement;
				const label = container?.querySelector('label')?.textContent?.trim()?.substring(0, 60) || `vue-select-${i}`;
				const displayVal = sel.querySelector('[data-test="kds-select-box-display-value"]')?.textContent?.trim() || '';
				return { index: i, label, currentValue: displayVal, type: 'kds-select-box' };
			});
		}
		const generic = document.querySelectorAll('[data-test*="select"], [class*="select-toggle"], [class*="dropdown-toggle"]');
		return Array.from(generic).map((el, i) => {
			const label = el.closest('label')?.textContent?.trim()?.substring(0, 60) || `vue-select-${i}`;
			return { index: i, label, currentValue: el.textContent?.trim()?.substring(0, 40), type: 'generic-vue' };
		});
	};
	const vueSelectFill = async (labelOrIndex, value) => {
		let selects = document.querySelectorAll('[data-test="kds-select-box"], .kds-select-box');
		let target;
		if (typeof labelOrIndex === 'number') {
			target = selects[labelOrIndex];
		} else {
			for (const sel of selects) {
				const container = sel.closest('[class*="question"]') || sel.parentElement;
				const label = container?.querySelector('label')?.textContent?.trim() || '';
				if (label.toLowerCase().includes(labelOrIndex.toLowerCase())) {
					target = sel;
					break;
				}
			}
		}
		if (!target) {
			const toggles = document.querySelectorAll('[data-test*="multiselect-toggle"], [data-test*="select-toggle"]');
			if (typeof labelOrIndex === 'number') {
				target = toggles[labelOrIndex];
			}
		}
		if (!target) return JSON.stringify({ error: 'Vue select not found', labelOrIndex });
		const toggle = target.querySelector('[data-test="multiselect-toggle"]') || target;
		toggle.click();
		toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		toggle.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
		toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		await new Promise(r => setTimeout(r, 400));
		const optionSelectors = [
			'[data-test="kds-select-box-option"]',
			'[role="option"]',
			'.dropdown-item',
			'li[class*="option"]',
			'[class*="select-option"]',
		];
		let clicked = false;
		for (const sel of optionSelectors) {
			const options = document.querySelectorAll(sel);
			for (const opt of options) {
				if (opt.textContent?.trim().toLowerCase().includes(value.toLowerCase())) {
					opt.click();
					opt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
					clicked = true;
					break;
				}
			}
			if (clicked) break;
		}
		if (!clicked) {
			const allVisible = [];
			for (const sel of optionSelectors) {
				document.querySelectorAll(sel).forEach(o => {
					if (o.offsetParent) allVisible.push(o.textContent?.trim()?.substring(0, 40));
				});
			}
			return JSON.stringify({ error: 'Option not found', value, availableOptions: allVisible });
		}
		return JSON.stringify({ success: true, value, labelOrIndex });
	};
	const tomSelectList = () => {
		const selects = document.querySelectorAll('select.tomselected, input.tomselected, .ts-wrapper select');
		return Array.from(selects).map((sel, i) => {
			const ts = sel.tomselect;
			const label = sel.closest('label')?.textContent?.trim()?.substring(0, 60)
				|| sel.previousElementSibling?.textContent?.trim()?.substring(0, 60)
				|| sel.id || `tom-select-${i}`;
			return {
				index: i,
				id: sel.id,
				label,
				currentValue: ts ? ts.getValue() : sel.value,
				options: ts ? Object.keys(ts.options).slice(0, 10) : [],
				isMulti: ts ? ts.settings.mode === 'multi' : sel.multiple,
			};
		});
	};
	const tomSelectFill = async (labelOrIndex, values) => {
		const selects = document.querySelectorAll('select.tomselected, input.tomselected, .ts-wrapper select');
		let target;
		if (typeof labelOrIndex === 'number') {
			target = selects[labelOrIndex];
		} else {
			for (const sel of selects) {
				const lbl = sel.id || sel.closest('label')?.textContent?.trim() || '';
				if (lbl.toLowerCase().includes(labelOrIndex.toLowerCase())) {
					target = sel;
					break;
				}
			}
		}
		if (!target) return JSON.stringify({ error: 'TomSelect not found', labelOrIndex });
		const ts = target.tomselect;
		if (!ts) return JSON.stringify({ error: 'No tomselect instance', labelOrIndex });
		const stringValues = values.filter(v => typeof v === 'string');
		const numericValues = values.filter(v => typeof v === 'number');
		if (stringValues.length) {
			for (const sv of stringValues) {
				const existing = Object.values(ts.options).find(o =>
					o.text?.toLowerCase().includes(sv.toLowerCase()) || o.value == sv
				);
				if (existing) {
					numericValues.push(Number(existing.value));
				} else {
					const apiBase = ts.settings?.loadUrl || ts.settings?.source;
					if (apiBase) {
						try {
							const resp = await fetch(apiBase.replace('{query}', encodeURIComponent(sv)));
							const data = await resp.json();
							const results = data.results || data;
							for (const r of results) {
								ts.addOption(r);
								if (r.text?.toLowerCase().includes(sv.toLowerCase())) {
									numericValues.push(Number(r.value || r.id || r.pk));
								}
							}
						} catch (e) {
						}
					}
				}
			}
		}
		const pks = numericValues.map(Number);
		ts.setValue(ts.settings.mode === 'multi' ? pks : (pks[0] || ''));
		return JSON.stringify({ success: true, setValues: pks, labelOrIndex });
	};
	const vueCheckboxList = () => {
		const boxes = document.querySelectorAll('input[type="checkbox"]');
		return Array.from(boxes).filter(b => b.offsetParent || b.closest('label')?.offsetParent).map((cb, i) => {
			const label = document.querySelector(`label[for="${cb.id}"]`);
			const labelText = label?.textContent?.trim()?.substring(0, 60)
				|| cb.closest('label')?.textContent?.trim()?.substring(0, 60)
				|| cb.name || cb.id || `checkbox-${i}`;
			return { index: i, id: cb.id, name: cb.name, label: labelText, checked: cb.checked, required: cb.required || cb.closest('[class*="required"], [class*="obligatory"]') !== null };
		});
	};
	const vueCheckboxCheck = (labelOrIndex) => {
		let cb;
		if (typeof labelOrIndex === 'number') {
			const boxes = document.querySelectorAll('input[type="checkbox"]');
			cb = boxes[labelOrIndex];
		} else {
			const boxes = document.querySelectorAll('input[type="checkbox"]');
			for (const b of boxes) {
				const label = document.querySelector(`label[for="${b.id}"]`);
				const labelText = (label?.textContent || b.closest('label')?.textContent || b.name || b.id || '').toLowerCase();
				if (labelText.includes(labelOrIndex.toLowerCase()) || b.id?.toLowerCase().includes(labelOrIndex.toLowerCase()) || b.name?.toLowerCase().includes(labelOrIndex.toLowerCase())) {
					cb = b;
					break;
				}
			}
		}
		if (!cb) return JSON.stringify({ error: 'Checkbox not found', labelOrIndex });
		if (cb.checked) return JSON.stringify({ success: true, alreadyChecked: true, labelOrIndex });
		const label = document.querySelector(`label[for="${cb.id}"]`);
		if (label) {
			label.click();
		} else if (cb.closest('label')) {
			cb.closest('label').click();
		} else {
			cb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			cb.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
			cb.click();
			cb.dispatchEvent(new Event('change', { bubbles: true }));
		}
		return JSON.stringify({ success: cb.checked, labelOrIndex, method: label ? 'label-click' : 'event-chain' });
	};
	const vueCheckboxUncheck = (labelOrIndex) => {
		let cb;
		if (typeof labelOrIndex === 'number') {
			cb = document.querySelectorAll('input[type="checkbox"]')[labelOrIndex];
		} else {
			for (const b of document.querySelectorAll('input[type="checkbox"]')) {
				const label = document.querySelector(`label[for="${b.id}"]`);
				const labelText = (label?.textContent || b.closest('label')?.textContent || b.name || b.id || '').toLowerCase();
				if (labelText.includes(labelOrIndex.toLowerCase()) || b.id?.toLowerCase().includes(labelOrIndex.toLowerCase())) {
					cb = b;
					break;
				}
			}
		}
		if (!cb) return JSON.stringify({ error: 'Checkbox not found', labelOrIndex });
		if (!cb.checked) return JSON.stringify({ success: true, alreadyUnchecked: true, labelOrIndex });
		const label = document.querySelector(`label[for="${cb.id}"]`);
		if (label) {
			label.click();
		} else if (cb.closest('label')) {
			cb.closest('label').click();
		} else {
			cb.click();
			cb.dispatchEvent(new Event('change', { bubbles: true }));
		}
		return JSON.stringify({ success: !cb.checked, labelOrIndex });
	};
	const cookieBanner = () => {
		const result = { found: false, dismissed: false, method: null, details: null };
		const oneTrust = document.querySelector('#onetrust-accept-btn-handler, #onetrust-pc-btn-handler');
		if (oneTrust) {
			oneTrust.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'OneTrust';
			return JSON.stringify(result);
		}
		const cookiebot = document.querySelector('#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll, #CybotCookiebotDialogBodyButtonAccept');
		if (cookiebot) {
			cookiebot.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'Cookiebot';
			return JSON.stringify(result);
		}
		const cli = document.querySelector('#cookie_action_close_header, .cli-accept-btn, #wt-cli-accept-all-btn');
		if (cli) {
			cli.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'CookieLawInfo';
			return JSON.stringify(result);
		}
		const didomi = document.querySelector('#didomi-notice-agree-button, button[id*="didomi"][id*="agree"]');
		if (didomi) {
			didomi.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'Didomi';
			return JSON.stringify(result);
		}
		const qc = document.querySelector('.qc-cmp-button[mode="primary"], button.qc-cmp-button');
		if (qc) {
			qc.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'Quantcast';
			return JSON.stringify(result);
		}
		const acceptPatterns = /^(accept all|accept|acceptera|agree|got it|alle akzeptieren|tout accepter|accepter tout|ok,|ok$|allow all|godkänn alla|godkänn|allow cookies|i agree|alles akzeptieren|verstehen|understood|einverstanden)/i;
		const containers = document.querySelectorAll(
			'[class*="cookie" i], [id*="cookie" i], [class*="consent" i], [id*="consent" i], '
			+ '[class*="banner" i], [id*="banner" i], [class*="notice" i], [id*="notice" i], '
			+ '[class*="popup" i], [class*="overlay" i], [role="dialog"], [class*="modal"]'
		);
		const candidates = [];
		for (const c of containers) {
			if (!c.offsetParent) continue;
			c.querySelectorAll('button, a, [role="button"]').forEach(btn => {
				if (!btn.offsetParent) return;
				const t = btn.textContent?.trim();
				if (t && acceptPatterns.test(t)) {
					candidates.push({ btn, text: t, container: c.className?.substring(0, 40) });
				}
			});
		}
		if (candidates.length) {
			const best = candidates.find(c => /accept all|alle akzeptieren|allow all|godkänn alla/i.test(c.text)) || candidates[0];
			best.btn.click();
			result.found = true;
			result.dismissed = true;
			result.method = 'generic-container';
			result.details = best.text;
			return JSON.stringify(result);
		}
		const allBtns = document.querySelectorAll('button, a, [role="button"]');
		for (const btn of allBtns) {
			if (!btn.offsetParent) continue;
			const t = btn.textContent?.trim();
			if (t && acceptPatterns.test(t)) {
				const style = window.getComputedStyle(btn.closest('div, section, aside') || btn);
				if (style.position === 'fixed' || style.position === 'sticky') {
					btn.click();
					result.found = true;
					result.dismissed = true;
					result.method = 'generic-fixed';
					result.details = t.substring(0, 40);
					return JSON.stringify(result);
				}
			}
		}
		result.found = false;
		result.details = 'No cookie banner detected';
		return JSON.stringify(result);
	};
	window.__b97 = window.__b97 || {};
	window.__b97.form = { reactSelectList, reactSelectFill, vueSelectList, vueSelectFill, tomSelectList, tomSelectFill, vueCheckboxList, vueCheckboxCheck, vueCheckboxUncheck, cookieBanner };
})();
