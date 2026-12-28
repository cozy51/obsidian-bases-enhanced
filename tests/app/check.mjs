// Checks the built plugin in a real Obsidian. See harness.mjs for what it needs.
//   node tests/app/check.mjs <layout|search|data|large|embed>   (one or more; all when left out)
import path from 'node:path';
import process from 'node:process';
import { launch } from './harness.mjs';
import { base, notes } from './fixtures.mjs';

const results = [];
const wait = (page, ms) => page.waitForTimeout(ms);
function check(name, pass, detail = '') {
	results.push(pass);
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== '' ? `  ${JSON.stringify(detail)}` : ''}`);
}
const shot = (page, name) => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }) : undefined;

async function open(page, file) {
	await page.evaluate(async (name) => window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath(name)), file);
	await page.waitForSelector('.bases-tbody .bases-tr');
	await wait(page, 700);
}
const names = (page) => page.$$eval('.bases-tbody .bases-tr', (rows) => rows
	.map((row) => [row.getBoundingClientRect().top, row.querySelector('.bases-td')?.textContent.trim()])
	.sort((left, right) => left[0] - right[0]).map(([, name]) => name).filter(Boolean));
/** Rows that overlap, leave a gap, or cut off what is in them. */
const badRows = (page) => page.evaluate(() => {
	const bad = [];
	const boxes = [];
	for (const row of document.querySelectorAll('.bases-tbody .bases-tr')) {
		if (!row.offsetParent) continue;
		const box = row.getBoundingClientRect();
		const name = row.querySelector('.bases-td')?.textContent.trim();
		boxes.push([box.top, box.bottom, name]);
		for (const element of row.querySelectorAll('[data-property] .metadata-input-longtext, [data-property] .multi-select-pill')) {
			const inner = element.getBoundingClientRect();
			if (inner.bottom > box.bottom + 1 || inner.top < box.top - 1) bad.push(`${name}: outside`);
			const content = element.querySelector('.multi-select-pill-content') ?? element;
			if (content.scrollHeight > content.clientHeight + 2 || content.scrollWidth > content.clientWidth + 1) bad.push(`${name}: cut off`);
		}
	}
	boxes.sort((left, right) => left[0] - right[0]);
	boxes.forEach(([top], index) => {
		if (index && Math.abs(top - boxes[index - 1][1]) > 1.5) bad.push(`${boxes[index][2]}: ${Math.round(top - boxes[index - 1][1])}px from the row above`);
	});
	return bad;
});
const allWrapped = `    basesEnhanced:
      version: 1
      rowHeight: {mode: auto}
      columns:
        note.故障モード: {textWrap: wrap}
        note.分類: {pillTextWrap: true}
        note.SEV: {align: center, headerAlign: center, valign: middle}
`;
const wrapPills = 'basesStudio:\n  version: 1\n  properties:\n    note.分類: {pills: {wrap: true}}\n';

const scenarios = {
	async layout() {
		const app = await launch({ files: { ...notes(60), '一覧.base': base({ view: allWrapped, root: wrapPills }), '標準.base': base() } });
		const { page } = app;
		try {
			await open(page, '一覧.base');
			check('長い日本語とタグが欠けず、行が重ならない', !(await badRows(page)).length, await badRows(page));
			check('複数のタグが複数行に並ぶ', await page.evaluate(() => {
				const pills = [...[...document.querySelectorAll('.bases-tbody .bases-tr')].find((row) => row.textContent.includes('0003')).querySelectorAll('.multi-select-pill')];
				return pills.length === 4 && new Set(pills.map((pill) => Math.round(pill.getBoundingClientRect().top))).size > 1;
			}));
			const heights = await page.$$eval('.bases-tbody .bases-tr', (rows) => rows.map((row) => row.offsetHeight));
			check('行ごとに高さが異なる(自動調整)', new Set(heights).size > 1, heights);
			for (const at of [0.5, 1, 0]) {
				await page.evaluate((part) => { const view = document.querySelector('.bases-view'); view.scrollTop = part * view.scrollHeight; }, at);
				await wait(page, 500);
				check(`スクロール位置 ${at * 100}% でも欠け・重なりなし`, !(await badRows(page)).length, await badRows(page));
			}
			// Column width.
			const before = await page.$eval('.bases-tbody .bases-tr', (row) => row.offsetHeight);
			const handle = page.locator('.bases-thead .bases-td').nth(1).locator('.bases-table-header-resizer');
			const box = await handle.boundingBox();
			await page.mouse.move(box.x + 2, box.y + 10);
			await page.mouse.down();
			await page.mouse.move(box.x - 60, box.y + 10, { steps: 6 });
			await page.mouse.move(box.x - 110, box.y + 10, { steps: 6 });
			await page.mouse.up();
			await wait(page, 700);
			const after = await page.$eval('.bases-tbody .bases-tr', (row) => row.offsetHeight);
			check('列を狭めると行が高くなる', after > before, { before, after });
			check('列幅変更後も欠け・重なりなし', !(await badRows(page)).length, await badRows(page));
			await shot(page, 'layout-auto');
			// Every combination of the two alignments, with a rule on the same cell.
			await page.evaluate(() => {
				const view = window.app.workspace.getLeavesOfType('bases')[0].view;
				window.beController = view.controller;
			});
			const position = async (align, valign) => {
				await page.evaluate(([a, v]) => {
					const config = window.beController.getViewConfig();
					config.set('basesEnhanced', { version: 1, rowHeight: { mode: 'fixed', px: 90 }, columns: {
						'note.SEV': { ...(a && { align: a }), ...(v && { valign: v }) },
						'note.状態': { ...(a && { align: a }), ...(v && { valign: v }) },
						'note.分類': { ...(a && { align: a }), ...(v && { valign: v }) },
						'formula.RPN': { ...(a && { align: a }), ...(v && { valign: v }) },
					} });
				}, [align, valign]);
				await wait(page, 350);
				return page.evaluate(() => {
					const row = [...document.querySelectorAll('.bases-tbody .bases-tr')].find((item) => item.textContent.includes('0003'));
					return Object.fromEntries(['note.SEV', 'note.状態', 'formula.RPN'].map((id) => {
						const cell = row.querySelector(`[data-property="${id}"]`);
						const outer = cell.getBoundingClientRect();
						const range = document.createRange();
						const input = cell.querySelector('input');
						let inner;
						if (input) {
							// The text of an input has no box; its own alignment places it.
							const style = getComputedStyle(input);
							const ratio = { left: 0, start: 0, center: 0.5, right: 1, end: 1 }[style.textAlign];
							const rect = input.getBoundingClientRect();
							return [id, [outer.width > rect.width * 1.5 ? (rect.left + rect.width / 2 - outer.left) / outer.width : ratio, (rect.top + rect.height / 2 - outer.top) / outer.height, outer.height]];
						}
						const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
						range.selectNodeContents(walker.nextNode());
						inner = range.getBoundingClientRect();
						return [id, [(inner.left + inner.width / 2 - outer.left) / outer.width, (inner.top + inner.height / 2 - outer.top) / outer.height, outer.height]];
					}));
				});
			};
			const horizontal = { left: (x) => x < 0.45, center: (x) => Math.abs(x - 0.5) < 0.06, right: (x) => x > 0.55 };
			const vertical = { top: (y) => y < 0.35, middle: (y) => Math.abs(y - 0.5) < 0.08, bottom: (y) => y > 0.65 };
			for (const [align, isX] of Object.entries(horizontal)) {
				for (const [valign, isY] of Object.entries(vertical)) {
					const at = await position(align, valign);
					check(`水平 ${align} × 垂直 ${valign}(数値・文字列・数式)`, Object.values(at).every(([x, y]) => isX(x) && isY(y)), at);
				}
			}
			check('固定高さ 90px', (await position('center', 'middle'))['note.SEV'][2] >= 89, await position('center', 'middle'));
			// A rule and an alignment on the same cell, and text on one line.
			await page.evaluate(() => {
				window.beController.getViewConfig().set('basesEnhanced', { version: 1, columns: {
					'note.SEV': { align: 'center' }, 'note.故障モード': { textWrap: 'nowrap' },
				} });
				const { enhancer } = window.app.plugins.plugins['bases-enhanced'];
				const scope = enhancer.scopeOf(document.querySelector('.bases-view'));
				const store = enhancer.scopedStore(scope);
				const rule = store.addRule('note.SEV');
				store.updateRule(rule.id, { propertyId: 'note.SEV', operator: 'greater-or-equal', operand: '4', color: { kind: 'preset', name: 'red' }, target: 'cell', enabled: true });
			});
			await wait(page, 700);
			const formatted = await page.$$eval('.bases-tbody [data-property="note.SEV"]', (cells) => cells.map((cell) => ({
				value: Number(cell.querySelector('input')?.value ?? cell.textContent),
				rule: cell.classList.contains('bpc-rule-cell'), center: cell.classList.contains('be-align-center'),
				filled: getComputedStyle(cell).backgroundColor !== 'rgba(0, 0, 0, 0)' || getComputedStyle(cell.firstElementChild).backgroundColor !== 'rgba(0, 0, 0, 0)',
			})).filter(({ value }) => value));
			check('条件付き書式と中央揃えの併用', formatted.length > 5 && formatted.every((cell) => cell.center && cell.rule === (cell.value >= 4) && (!cell.rule || cell.filled)), formatted.slice(0, 6));
			check('1行表示(省略記号)', await page.$$eval('.bases-tbody [data-property="note.故障モード"] .metadata-input-longtext', (items) => items.filter((item) => item.offsetHeight >= 31 || getComputedStyle(item).textOverflow !== 'ellipsis').map((item) => [item.offsetHeight, getComputedStyle(item).textOverflow, item.closest('.bases-td').className, item.textContent.length])).then((bad) => !bad.length));
			await shot(page, 'rules');
			await page.evaluate(() => window.beController.getViewConfig().set('basesEnhanced', undefined));
			await wait(page, 400);
			check('設定を消すと標準の高さに戻る', await page.$eval('.bases-tbody .bases-tr', (row) => row.offsetHeight) <= 31);
			// A number edited in the table is saved in the note.
			await open(page, '一覧.base');
			await page.locator('.bases-tbody [data-property="note.SEV"] input').first().click();
			await wait(page, 200);
			await page.keyboard.press('ControlOrMeta+A');
			await page.keyboard.type('77');
			await page.keyboard.press('Enter');
			await wait(page, 900);
			const saved = (await Promise.all(['0001', '0002', '0003'].map((name) => app.read(`fmea/${name}.md`)))).filter((text) => text.includes('SEV: 77'));
			check('セルの編集がノートに保存される', saved.length === 1, saved.length);
			// The remove button of a pill whose text wraps.
			const pill = page.locator('.bases-tbody [data-property="note.分類"] .multi-select-pill').first();
			await pill.hover();
			await pill.click({ position: { x: 5, y: 5 } });
			await wait(page, 200);
			const remove = await pill.evaluate((element) => {
				const button = element.querySelector('.multi-select-pill-remove-button').getBoundingClientRect();
				const text = element.querySelector('.multi-select-pill-content').getBoundingClientRect();
				const outer = element.getBoundingClientRect();
				return { width: button.width, inside: button.right <= outer.right + 1 && button.bottom <= outer.bottom + 1, apart: button.left >= text.right - 1 };
			});
			check('タグの削除ボタンが文字と重ならない', remove.inside && remove.apart, remove);
			await page.keyboard.press('Delete');
			await wait(page, 900);
			check('キーボードでタグを削除', !(await app.read('fmea/0001.md')).includes('重要管理特性'), await app.read('fmea/0001.md'));
			// A layout change and a colour rule within the seconds before Obsidian saves the first.
			await page.evaluate(() => {
				window.beController.getViewConfig().set('columnSize', { 'note.故障モード': 222 });
				window.beController.getViewConfig().set('basesEnhanced', { version: 1, columns: { 'note.SEV': { valign: 'bottom' } } });
				const { enhancer } = window.app.plugins.plugins['bases-enhanced'];
				const rule = enhancer.scopedStore(enhancer.scopeOf(document.querySelector('.bases-view'))).addRule('note.OCC');
				window.beRule = rule.id;
			});
			await wait(page, 3000);
			const both = await app.read('一覧.base');
			check('続けて行った変更が両方とも保存される', both.includes('222') && both.includes('valign: bottom') && both.includes(await page.evaluate(() => window.beRule)), both);
			const file = await app.read('一覧.base');
			check('未知の設定(ルート・ビュー)を保持', file.includes('このまま') && file.includes('残す'));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	async search() {
		const app = await launch({ files: { ...notes(60), '一覧.base': base({ limit: '    limit: 15\n' }) } });
		const { page } = app;
		const status = () => page.locator('.be-pagination__status').first().textContent();
		const next = () => page.locator('.be-pagination__button').nth(2).click();
		try {
			await open(page, '一覧.base');
			check('1ページ15件で表示', /1 \/ 4.*60/.test(await status()), await status());
			await next();
			await wait(page, 500);
			check('次のページ', (await names(page))[0] === '0016', await names(page));
			await shot(page, 'pages');
			await page.locator('.bases-thead .bases-td').filter({ hasText: '状態' }).click();
			await page.waitForSelector('.be-search-popover input');
			await wait(page, 200);
			check('ポップオーバーのアイコンを表示', await page.locator('.be-search-popover button svg').count() === 3, await page.locator('.be-search-popover button svg').count());
			await page.keyboard.type('完了');
			await wait(page, 900);
			check('列内検索とページ分割の併用', /1 \/ 2.*20/.test(await status()), await status());
			await shot(page, 'search');
			await page.keyboard.press('Escape');
			const states = await page.$$eval('.bases-tbody [data-property="note.状態"]', (cells) => [...new Set(cells.map((cell) => cell.textContent.trim()).filter(Boolean))]);
			check('検索結果だけを表示', states.length === 1 && states[0] === '完了', states);
			check('見出しに検索中の印', await page.locator('.be-column-search-active').count() === 1);
			// The heading menu.
			await page.locator('.bases-thead .bases-td').filter({ hasText: 'SEV' }).click({ button: 'right' });
			await wait(page, 300);
			const menu = await page.locator('.menu').innerText();
			check('右クリックメニューに検索と配置', menu.includes('この列を検索') && menu.includes('配置と折り返し'), menu);
			await shot(page, 'menu');
			await page.locator('.menu-item').filter({ hasText: '配置と折り返し' }).click();
			await page.waitForSelector('.be-column-layout');
			check('右クリックした列が選択済み', (await page.locator('.be-column-layout__column[aria-pressed="true"]').allTextContents()).join() === 'SEV');
			await page.keyboard.press('Escape');
			// Clear, then sort and group with the native controls.
			await page.locator('.bases-thead .bases-td').filter({ hasText: '状態' }).click();
			await page.locator('.be-search-popover__clear').click();
			await wait(page, 700);
			check('検索を解除すると全件に戻る', /60/.test(await status()), await status());
			await page.locator('.be-search-popover__sort').nth(1).click();
			// Obsidian saves a Base a moment after the change.
			await wait(page, 2600);
			await page.keyboard.press('Escape');
			check('並べ替えがBaseに保存される', /sort:[\s\S]*DESC/.test(await app.read('一覧.base')), await app.read('一覧.base'));
			await page.evaluate(() => {
				const { controller } = window.app.workspace.getLeavesOfType('bases')[0].view;
				window.beLimit = (value) => controller.getViewConfig().setLimit(value);
				window.beLimit(10);
			});
			await wait(page, 700);
			check('件数を変えるとページ数が変わる', /\/ 6/.test(await status()), await status());
			await page.evaluate(() => window.app.commands.executeCommandById('bases-enhanced:toggle-pagination'));
			await wait(page, 600);
			check('ページ分割をオフ', !await page.locator('.be-pagination').first().isVisible().catch(() => false));
			await page.evaluate(() => window.app.commands.executeCommandById('bases-enhanced:toggle-pagination'));
			await wait(page, 2600);
			// Group by.
			await page.evaluate(async () => {
				const file = window.app.vault.getFileByPath('一覧.base');
				await window.app.vault.process(file, (text) => text.replace('    name: 一覧\n', '    name: 一覧\n    groupBy:\n      property: note.状態\n      direction: ASC\n'));
			});
			await wait(page, 1200);
			check('グループ化との併用', await page.locator('.bases-group-heading').count() > 0 && /60/.test(await status()), await status());
			await shot(page, 'group');
			// The New button.
			await page.locator('.bases-toolbar-new-item-menu').click({ button: 'right' });
			await wait(page, 300);
			check('新規ボタンの右クリックメニュー', (await page.locator('.menu').innerText()).includes('テンプレート'));
			await page.keyboard.press('Escape');
			await page.evaluate(async () => {
				await window.app.vault.create('テンプレート.md', '---\nSEV: 9\n---\n作成: {{title}}\n');
				window.app.plugins.plugins['bases-enhanced'].enhanced.setNewButtonAction('一覧.base::一覧', { type: 'template', templatePath: 'テンプレート.md' });
			});
			const before = await page.evaluate(() => window.app.vault.getMarkdownFiles().map((file) => file.path));
			await page.locator('.bases-toolbar-new-item-menu .text-icon-button').first().click();
			await wait(page, 1500);
			const created = await page.evaluate(async (known) => {
				const file = window.app.vault.getMarkdownFiles().find((item) => !known.includes(item.path));
				return file ? window.app.vault.read(file) : null;
			}, before);
			check('新規ボタンでテンプレートから作成', created?.includes('SEV: 9') && created.includes('作成: '), created);
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	async data() {
		const visuals = {
			schemaVersion: 11, paletteTemplateId: 'default',
			options: { 'note.状態::%E5%AE%8C%E4%BA%86': { propertyId: 'note.状態', value: '完了', override: { kind: 'preset', name: 'green' } } },
			rules: [{ id: 'shared-sev', name: '重大', enabled: true, propertyId: 'note.SEV', operator: 'is-not-empty', target: 'cell', scope: 'base', color: { kind: 'preset', name: 'red' }, backgroundOpacity: 30 }],
			future: { keep: true },
		};
		const utilities = { controlPosition: 'both', leftClickColumnSearch: false, newButtonActions: {} };
		const app = await launch({
			files: { ...notes(12), '一覧.base': base({ view: allWrapped, root: wrapPills, limit: '    limit: 5\n' }), '別.base': base() },
			pluginData: { 'bases-pill-colors': visuals, 'bases-utilities': utilities },
		});
		let { page } = app;
		try {
			const folder = path.join(app.vault, '.obsidian/plugins');
			const { readFile, readdir } = await import('node:fs/promises');
			const original = await readFile(path.join(folder, 'bases-pill-colors/data.json'), 'utf8');
			const run = () => page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].runMigration());
			const report = await run();
			await wait(page, 500);
			const first = await readFile(path.join(folder, 'bases-enhanced/data.json'), 'utf8');
			check('設定の移行', first.includes('"controlPosition": "both"') && first.includes('完了') && report.includes('バックアップ'), report);
			await run();
			await wait(page, 500);
			check('2回目は何も変えない', await readFile(path.join(folder, 'bases-enhanced/data.json'), 'utf8') === first);
			check('元の設定ファイルは無変更', await readFile(path.join(folder, 'bases-pill-colors/data.json'), 'utf8') === original);
			const backups = await readdir(path.join(folder, 'bases-enhanced/backups'));
			check('バックアップは1件', backups.length === 1 && (await readdir(path.join(folder, 'bases-enhanced/backups', backups[0]))).length === 3, backups);
			await open(page, '一覧.base');
			check('コントロールが上下に表示', await page.locator('.be-pagination').count() === 2);
			// The settings, in their own window.
			const settings = await openSettings(page);
			const text = await settings.locator('body').innerText();
			check('設定画面の6カテゴリ', ['一般設定', '表示・書式', '検索・操作', 'ページ分割', '設定移行', 'プラグイン情報'].every((name) => text.includes(name)), text);
			await shot(settings, 'settings');
			// The colours and rules taken over, given to one of the two Bases, through the settings.
			const untouched = await app.read('別.base');
			check('反映前はルールが表に出ない', await page.locator('.bases-tbody .bpc-rule-cell').count() === 0);
			await settings.getByRole('button', { name: 'Baseを選ぶ' }).click();
			await wait(page, 500);
			const holder = await page.locator('.be-apply-list').count() ? page : settings;
			check('反映先のBaseを一覧表示', await holder.locator('.be-apply-list .be-apply-item').count() === 2, await holder.locator('body').innerText());
			await shot(holder, 'apply');
			await holder.locator('.be-apply-item', { hasText: '別.base' }).locator('input').click();
			await holder.getByRole('button', { name: '1 件のBaseに反映' }).click();
			await wait(page, 1500);
			const applied = await app.read('一覧.base');
			check('選んだBaseだけに反映', applied.includes('shared-sev') && applied.includes('完了') && applied.includes('basesEnhanced') && await app.read('別.base') === untouched, applied);
			check('開いている表にすぐ反映', await page.locator('.bases-tbody .bpc-rule-cell').count() > 0);
			check('反映の結果を表示', (await settings.locator('body').innerText()).includes('1 件のBaseに反映しました'));
			await page.evaluate(() => window.app.setting.close());
			// Each feature off, and on again.
			const marks = () => page.evaluate(() => ({
				own: document.querySelectorAll('[class*="be-"][class*="bases"], .be-pagination, .be-row-auto').length,
				pills: document.querySelectorAll('.bpc-pill').length,
				all: [...document.querySelectorAll('.bases-view *, .bases-view, .bases-toolbar *')].filter((item) => /(^|\s)(be|bpc)-/.test(item.getAttribute('class') ?? '')).length,
				data: document.querySelectorAll('[data-bpc-key]').length,
				styles: [...document.querySelectorAll('.bases-view [style]')].filter((item) => /--(be|bpc)-/.test(item.getAttribute('style'))).length,
			}));
			const feature = (name, on) => page.evaluate(([key, value]) => window.app.plugins.plugins['bases-enhanced'].enhanced.setFeature(key, value), [name, on]);
			await feature('pagination', false);
			await feature('pillColors', false);
			await wait(page, 700);
			const off = await marks();
			check('機能ごとに無効化', off.pills === 0 && await page.locator('.be-pagination:visible').count() === 0, off);
			await feature('pagination', true);
			await feature('pillColors', true);
			await wait(page, 700);
			check('再び有効化', (await marks()).pills > 0);
			// Restart.
			page = await app.restart();
			await open(page, '一覧.base');
			check('再起動後も設定を維持', await page.locator('.be-row-auto').count() === 1 && await page.locator('.be-pagination').count() === 2 && !(await badRows(page)).length, await badRows(page));
			// Off: Bases as Obsidian shows it.
			await page.evaluate(() => window.app.plugins.disablePlugin('bases-enhanced'));
			await wait(page, 900);
			const left = await marks();
			check('無効化で表示がすべて元に戻る', left.all === 0 && left.data === 0 && left.styles === 0, left);
			check('無効化後の行の高さは標準', await page.$$eval('.bases-tbody .bases-tr', (rows) => rows.every((row) => row.offsetHeight <= 31)));
			check('無効化後は並べ替えクリックが標準動作', !await page.locator('.bases-thead .bases-td').nth(1).click().then(() => wait(page, 300)).then(() => page.locator('.be-search-popover').count()));
			await page.evaluate(() => window.app.plugins.enablePlugin('bases-enhanced'));
			await wait(page, 900);
			check('再有効化で復帰', (await marks()).pills > 0 && await page.locator('.be-row-auto').count() === 1);
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	async conflict() {
		const others = (process.env.OTHER_PLUGINS ?? '').split(path.delimiter).filter(Boolean);
		if (!others.length) return console.log('SKIP  元プラグインとの同時使用(OTHER_PLUGINS 未指定)');
		const app = await launch({ files: { ...notes(12), '一覧.base': base({ limit: '    limit: 5\n' }) }, otherPlugins: others });
		const { page } = app;
		try {
			await open(page, '一覧.base');
			check('同時有効時は重複して動かない', await page.locator('.be-pagination').count() === 0 && await page.locator('.bpc-table-layout-button').count() <= 1);
			const settings = await openSettings(page);
			check('設定画面に競合を表示', (await settings.locator('body').innerText()).includes('が有効です'));
			await page.evaluate(() => window.app.setting.close());
			for (const id of ['bases-pill-colors', 'bases-utilities']) {
				await page.evaluate((name) => window.app.plugins.plugins['bases-enhanced'].disableConflicting(name), id);
			}
			await wait(page, 1000);
			check('元プラグインを無効にすると動き出す', await page.locator('.be-pagination:visible').count() === 1 && await page.locator('.bpc-table-layout-button').count() === 1);
		} finally { await app.close(); }
	},

	async large() {
		const app = await launch({ files: { ...notes(3000), '一覧.base': base({ view: allWrapped, root: wrapPills }), '標準.base': base() } });
		const { page } = app;
		try {
			const scroll = () => page.evaluate(async () => {
				const view = document.querySelector('.bases-view');
				view.scrollTop = 0;
				const frames = [];
				let last = performance.now();
				for (let step = 0; step < 90; step += 1) {
					view.scrollTop += 240;
					await new Promise((resolve) => requestAnimationFrame(resolve));
					const now = performance.now();
					frames.push(now - last);
					last = now;
				}
				frames.sort((left, right) => left - right);
				return { median: Math.round(frames[45]), p95: Math.round(frames[85]), max: Math.round(frames[89]) };
			});
			await page.waitForFunction(() => Object.keys(window.app.metadataCache.fileCache).length >= 3000, undefined, { timeout: 40000 });
			await open(page, '標準.base');
			const plain = await scroll();
			await open(page, '一覧.base');
			const auto = await scroll();
			await page.evaluate(() => window.app.plugins.disablePlugin('bases-enhanced'));
			await open(page, '標準.base');
			const native = await scroll();
			await page.evaluate(() => window.app.plugins.enablePlugin('bases-enhanced'));
			await wait(page, 800);
			await open(page, '一覧.base');
			console.log('INFO  1フレームのms(3000件)', JSON.stringify({ native, plain, auto }));
			check('3000件: 描画する行は画面分だけ', await page.locator('.bases-tbody .bases-tr').count() < 80, await page.locator('.bases-tbody .bases-tr').count());
			check('3000件: 自動調整でも1フレーム50ms以内(95%)', auto.p95 <= 50, auto);
			for (const at of [0.5, 1]) {
				await page.evaluate((part) => { const view = document.querySelector('.bases-view'); view.scrollTop = part * view.scrollHeight; }, at);
				await wait(page, 700);
				check(`3000件: ${at * 100}% で欠け・重なりなし`, !(await badRows(page)).length, await badRows(page));
			}
			await page.evaluate(() => { const view = document.querySelector('.bases-view'); view.scrollTop = view.scrollHeight; });
			await wait(page, 500);
			check('3000件: 最後の行まで表示', (await names(page)).includes('3000'), (await names(page)).slice(-3));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	async embed() {
		const two = `  - type: table\n    name: 別ビュー\n    order: [file.name, SEV]\n    basesEnhanced: {version: 1, columns: {note.SEV: {align: left}}}\n`;
		const app = await launch({
			language: 'en', dark: true,
			files: {
				...notes(30), '一覧.base': base({ view: allWrapped, root: wrapPills, views: two, limit: '    limit: 8\n' }),
				'note.md': `Before\n\n![[一覧.base]]\n\n\`\`\`base\n${base({ view: allWrapped, limit: '    limit: 4\n' })}\`\`\`\n\nAfter\n`,
			},
		});
		const { page } = app;
		try {
			await page.evaluate(async () => {
				await window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath('note.md'), { state: { mode: 'preview' } });
			});
			await page.waitForSelector('.bases-tbody .bases-tr');
			await wait(page, 1500);
			check('埋め込みとコードブロックでページ分割', await page.locator('.be-pagination').count() === 2, await page.locator('.be-pagination').count());
			check('英語表示', (await page.locator('.be-pagination__status').first().textContent()).startsWith('Page 1'));
			check('埋め込みでも欠け・重なりなし', !(await embedBad(page)).length, await embedBad(page));
			await shot(page, 'embed');
			// The same in an embedded Base, which Obsidian saves in another way.
			await page.evaluate(() => {
				const plugin = window.app.plugins.plugins['bases-enhanced'];
				const root = document.querySelector('.bases-embed .bases-view');
				const config = plugin.baseViews.forScope(root).config;
				config.set('basesEnhanced', { ...config.get('basesEnhanced'), marker: 'embedded' });
				window.beRule = plugin.enhancer.scopedStore(plugin.enhancer.scopeOf(root)).addRule('note.OCC').id;
			});
			await wait(page, 4000);
			const both = await app.read('一覧.base');
			check('埋め込みで続けて行った変更も両方保存される', both.includes('marker: embedded') && both.includes(await page.evaluate(() => window.beRule)), both);
			// The same Base in two panes, with two views.
			await page.evaluate(async () => {
				const file = window.app.vault.getFileByPath('一覧.base');
				await window.app.workspace.getLeaf('split').openFile(file);
				const leaf = window.app.workspace.getLeavesOfType('bases')[0];
				await leaf.setViewState({ ...leaf.getViewState(), state: { ...leaf.getViewState().state, viewName: '別ビュー' } });
			});
			await wait(page, 1200);
			const aligned = await page.evaluate(() => {
				const root = window.app.workspace.getLeavesOfType('bases')[0].view.containerEl;
				return [root.querySelector('[data-property="note.SEV"].be-align-left') !== null, root.querySelector('.be-row-auto') === null];
			});
			check('ビューごとに独立した設定', aligned.every(Boolean), aligned);
			await shot(page, 'panes');
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},
};

async function embedBad(page) {
	return page.evaluate(() => [...document.querySelectorAll('.bases-tbody')].flatMap((body) => {
		const boxes = [...body.querySelectorAll('.bases-tr')].map((row) => row.getBoundingClientRect()).sort((left, right) => left.top - right.top);
		return boxes.flatMap((box, index) => index && Math.abs(box.top - boxes[index - 1].bottom) > 1.5 ? [Math.round(box.top - boxes[index - 1].bottom)] : []);
	}));
}

async function openSettings(page) {
	const opened = page.context().waitForEvent('page', { timeout: 3000 }).catch(() => null);
	await page.evaluate(() => { window.app.setting.open(); window.app.setting.openTabById('bases-enhanced'); });
	const other = await opened;
	const target = other ?? page.context().pages().find((item) => item !== page) ?? page;
	await wait(page, 900);
	return target;
}

const chosen = process.argv.slice(2);
for (const name of chosen.length ? chosen : Object.keys(scenarios)) {
	console.log(`\n# ${name}`);
	try {
		await scenarios[name]();
	} catch (error) {
		check(`${name} を最後まで実行`, false, String(error).slice(0, 500));
	}
}
console.log(`\n${results.filter(Boolean).length} / ${results.length} passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
