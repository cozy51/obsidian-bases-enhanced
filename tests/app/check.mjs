// Checks the built plugin in a real Obsidian. See harness.mjs for what it needs.
//   node tests/app/check.mjs <layout|search|data|large|embed|select|selectForm|selectMode|selectors>   (one or more; all when left out)
import path from 'node:path';
import process from 'node:process';
import { launch } from './harness.mjs';
import { base, modeFiles, notes, selectData, selectFiles } from './fixtures.mjs';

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
		const app = await launch({ files: { ...notes(3000), '一覧.base': base({ view: allWrapped, root: wrapPills }), '標準.base': base() },
			pluginData: { 'bases-enhanced': { version: 1, enhanced: { selectProperties: ['分類', 'SEV', '状態'].map((property) => ({ id: property, property, folder: null, options: ['1', '2', '3'] })) } } } });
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
			await cell(page, '3000', 'note.SEV').click();
			await page.locator('.be-select-menu__item', { hasText: /^3$/ }).click();
			await wait(page, 900);
			check('3000件: 最後の行でも選択肢から保存', (await page.evaluate(() => window.app.vault.getMarkdownFiles().find((file) => file.basename === '3000').path).then((file) => app.read(file))).includes('SEV: 3\n'));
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

	async select() {
		const app = await launch({ files: selectFiles(), dark: process.env.DARK === '1', pluginData: { 'bases-enhanced': selectData } });
		const { page } = app;
		const native = { width: 0 };
		try {
			if (process.env.BODY_CLASS) await page.evaluate((name) => document.body.classList.add(name), process.env.BODY_CLASS);
			await open(page, '全体.base');
			await page.mouse.move(5, 5);
			const plugin = (on) => page.evaluate((value) => window.app.plugins.plugins['bases-enhanced'].enhanced.setFeature('propertySelect', value), on);
			// The cells, with the feature and without it: the same elements with the same look.
			const looks = () => page.evaluate(() => [...document.querySelectorAll('.bases-tbody .bases-td, .bases-tbody .bases-td *')].map((element) => {
				const style = getComputedStyle(element);
				const box = element.getBoundingClientRect();
				return [element.className, element.getAttribute('style'), style.backgroundColor, style.color, style.boxShadow, style.borderRadius, style.borderBottom, style.cursor, box.x, box.y, box.width, box.height].join('|');
			}).sort());
			const withSelect = await looks();
			await plugin(false);
			await wait(page, 500);
			const without = await looks();
			await plugin(true);
			await wait(page, 500);
			native.width = without.length;
			check('何も操作していないセルは標準と同じ要素・外観', withSelect.length > 40 && JSON.stringify(withSelect) === JSON.stringify(without), withSelect.filter((item, index) => item !== without[index]).slice(0, 2));

			// Each row has the choices of its note's folder, also for the same property name.
			const lists = {};
			for (const [note, expected] of [
				['m1', ['SRC系', 'HU300系', 'DX・IT・AI', 'その他']], ['t1', ['設計', '調査', '確認']], ['t2', ['設計', '調査', '確認']], ['x1', ['共通A', '共通B']],
			]) {
				await cell(page, note, 'note.category').click();
				lists[note] = await choices(page);
				check(`${note} の選択肢をすべて表示`, JSON.stringify(lists[note].options.filter((text) => expected.includes(text))) === JSON.stringify(expected) && lists[note].options.at(-1) === '未入力にする', lists[note]);
				if (note === 'm1') {
					check('現在の値にチェック', lists[note].checked.join() === 'HU300系', lists[note]);
					// Themes may fade the colours of an item in and out.
					await wait(page, 400);
					const colors = await menuColors(page);
					await page.locator('.be-select-menu__item').last().hover();
					await wait(page, 400);
					colors.push(...await menuColors(page));
					check('メニューの文字色と背景色が異なる', colors.every(([text, back]) => text !== back), colors);
					await shot(page, `select-menu${process.env.DARK === '1' ? '-dark' : ''}`);
				}
				await page.keyboard.press('Escape');
				check(`${note}: Escで閉じる`, await page.locator('.be-select-menu').count() === 0);
			}
			await cell(page, 't2', 'note.category').click();
			check('選択肢にない既存値も表示', (await choices(page)).checked.join() === '旧分類選択肢にない値', await choices(page));
			await page.keyboard.press('Escape');
			check('キャンセルでは何も変わらない', (await app.read('Tasks/sub/t2.md')).includes('category: 旧分類'));

			// Choosing.
			const before = await cell(page, 'm1', 'note.category').boundingBox();
			await cell(page, 'm1', 'note.category').click();
			await page.locator('.be-select-menu__item', { hasText: 'SRC系' }).click();
			await wait(page, 700);
			const mail = await app.read('Mail/m1.md');
			check('選んだ値だけを保存', mail === selectFiles()['Mail/m1.md'].replace('HU300系', 'SRC系'), mail);
			check('表に反映', (await cell(page, 'm1', 'note.category').innerText()).trim() === 'SRC系');
			const after = await cell(page, 'm1', 'note.category').boundingBox();
			check('選択の前後でセルの大きさは同じ', JSON.stringify(before) === JSON.stringify(after), { before, after });
			check('条件付き書式が選んだ値に反応', await cell(page, 'm1', 'note.category').evaluate((element) => element.classList.contains('bpc-rule-cell')));
			await page.keyboard.press('Control+z');
			await wait(page, 700);
			check('表の「元に戻す」で戻せる', (await app.read('Mail/m1.md')).includes('category: HU300系'), await app.read('Mail/m1.md'));

			// Numbers, filtering, the keyboard, empty and other values.
			await cell(page, 'f1', 'note.重要度').click();
			check('数値の選択肢 1〜10', (await choices(page)).options.slice(0, 10).join() === '1,2,3,4,5,6,7,8,9,10', await choices(page));
			await page.keyboard.type('１０');
			check('入力で絞り込み(全角も可)', (await choices(page)).options.join() === '10', await choices(page));
			await page.keyboard.press('Enter');
			await wait(page, 600);
			check('数値は数値のまま', /^重要度: 10$/m.test(await app.read('FMEA/f1.md')), await app.read('FMEA/f1.md'));
			await page.keyboard.press('ArrowDown');
			await page.keyboard.press('Enter');
			await wait(page, 400);
			check('表のキーボード操作からも開く', await page.locator('.be-select-menu').count() === 1 && await page.locator('.suggestion-container:not(.be-select-menu)').count() === 0);
			await page.keyboard.press('ArrowDown');
			await page.keyboard.press('Enter');
			await wait(page, 600);
			check('↑↓とEnterで選択', /^重要度: 3$/m.test(await app.read('FMEA/f2.md')), await app.read('FMEA/f2.md'));
			await cell(page, 'f1', 'note.重要度').click();
			await page.locator('.be-select-menu__item', { hasText: '未入力にする' }).click();
			await wait(page, 600);
			check('未入力にできる', /^重要度:\s*$/m.test(await app.read('FMEA/f1.md')), await app.read('FMEA/f1.md'));
			await cell(page, 'f1', 'note.重要度').click();
			await page.locator('.be-select-menu__item', { hasText: /^7$/ }).click();
			await wait(page, 600);
			check('未入力の数値プロパティも数値で保存', /^重要度: 7$/m.test(await app.read('FMEA/f1.md')), await app.read('FMEA/f1.md'));
			await cell(page, 't1', 'note.category').click();
			await page.keyboard.type('自由入力');
			check('許可していない値は候補に出ない', (await choices(page)).options.length === 0, await choices(page));
			await page.keyboard.press('Escape');
			await cell(page, 't1', 'note.担当').click();
			await page.keyboard.type('新しい人');
			await page.keyboard.press('Enter');
			await wait(page, 600);
			check('許可した場合は選択肢以外も保存', (await app.read('Tasks/t1.md')).includes('担当: 新しい人'), await app.read('Tasks/t1.md'));

			// A list keeps its other items, and stays open for the next one.
			await cell(page, 't1', 'note.工程').click();
			await page.locator('.be-select-menu__item', { hasText: '検査' }).click();
			await page.locator('.be-select-menu__item', { hasText: '組立' }).click();
			check('リストは続けて選べる', (await choices(page)).checked.join() === '特注選択肢にない値,検査', await choices(page));
			await page.keyboard.press('Escape');
			await wait(page, 600);
			check('リスト型のまま保存', /工程:\n\s+- 特注\n\s+- 検査\n/.test(await app.read('Tasks/t1.md')), await app.read('Tasks/t1.md'));

			// Closing, and cells without choices.
			await cell(page, 'm1', 'note.category').click();
			await cell(page, 'm1', 'note.category').click();
			check('同じセルの再クリックで閉じる', await page.locator('.be-select-menu').count() === 0);
			await cell(page, 'm1', 'note.category').click();
			await page.locator('.bases-toolbar').first().click({ position: { x: 500, y: 8 } });
			check('メニュー外のクリックで閉じる', await page.locator('.be-select-menu').count() === 0);
			await cell(page, 'm1', 'note.メモ').click();
			await wait(page, 200);
			check('選択式ではないセルは標準の編集', await page.locator('.be-select-menu').count() === 0 && await page.evaluate(() => document.activeElement.isContentEditable));
			await page.keyboard.press('Escape');
			await shot(page, `select-table${process.env.DARK === '1' ? '-dark' : ''}`);

			// The properties of a note, at its top and in the pane.
			await page.evaluate(async () => {
				await window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath('Mail/m2.md'));
				const leaf = window.app.workspace.getLeavesOfType('file-properties')[0] ?? window.app.workspace.getRightLeaf(false);
				await leaf.setViewState({ type: 'file-properties', active: false });
				await window.app.workspace.revealLeaf(leaf);
			});
			await wait(page, 1000);
			const top = page.locator('.workspace-leaf-content[data-type="markdown"] .metadata-property[data-property-key="category"] .metadata-property-value');
			const side = page.locator('.workspace-leaf-content[data-type="file-properties"] .metadata-property[data-property-key="category"] .metadata-property-value');
			await top.click();
			check('ノート上部のプロパティに同じ選択肢', (await choices(page)).options.slice(0, 4).join() === 'SRC系,HU300系,DX・IT・AI,その他', await choices(page));
			await shot(page, 'select-note');
			await page.locator('.be-select-menu__item', { hasText: 'その他' }).click();
			await wait(page, 800);
			check('ノートと両方の画面に反映', (await app.read('Mail/m2.md')).includes('category: その他') && (await top.innerText()).trim() === 'その他' && (await side.innerText()).trim() === 'その他', [await top.innerText(), await side.innerText()]);
			await side.click();
			await page.locator('.be-select-menu__item', { hasText: 'SRC系' }).click();
			await wait(page, 800);
			check('ファイルプロパティ画面からも変更', (await app.read('Mail/m2.md')).includes('category: SRC系') && (await top.innerText()).trim() === 'SRC系');
			await top.locator('xpath=..').focus();
			await page.keyboard.press('Enter');
			await wait(page, 300);
			check('プロパティのキーボード操作からも開く', await page.locator('.be-select-menu').count() === 1 && await page.locator('.suggestion-container:not(.be-select-menu)').count() === 0);
			await page.keyboard.press('Escape');
			// What is typed in the note just before is not lost.
			await page.evaluate(() => {
				const { editor } = window.app.workspace.getLeavesOfType('markdown')[0].view;
				editor.replaceRange('直前の入力', { line: editor.lastLine(), ch: 0 });
			});
			await top.click();
			await page.locator('.be-select-menu__item', { hasText: 'HU300系' }).click();
			await wait(page, 2500);
			const typed = await app.read('Mail/m2.md');
			check('直前に入力した本文と値の両方を保存', typed.includes('直前の入力') && typed.includes('category: HU300系'), typed);
			const hidden = page.locator('.workspace-leaf-content[data-type="markdown"] .metadata-property[data-property-key="担当"] .metadata-property-value');
			await hidden.click();
			await wait(page, 200);
			check('ノートへの適用をオフにした設定は標準のまま', await page.locator('.be-select-menu').count() === 0);
			await page.keyboard.press('Escape');

			// A Base inside a note.
			await page.evaluate(async () => {
				await window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath('埋め込み.md'), { state: { mode: 'preview' } });
			});
			await page.waitForSelector('.bases-embed .bases-tbody .bases-tr');
			await wait(page, 1200);
			await cell(page, 'm3', 'note.category').click();
			await page.locator('.be-select-menu__item', { hasText: 'DX・IT・AI' }).click();
			await wait(page, 700);
			check('埋め込みのBaseでも選択', (await app.read('Mail/m3.md')).includes('category: DX・IT・AI'), await app.read('Mail/m3.md'));

			// Search, order, pages, wrapping and automatic height together.
			await open(page, '併用.base');
			check('折り返し・自動調整と併用しても欠け・重なりなし', !(await badRows(page)).length, await badRows(page));
			await cell(page, 'm4', 'note.category').click();
			const longValue = 'とても長い選択肢の名前を全文折り返しと行の高さの自動調整で最後まで表示できることを確認するための値';
			check('列の種類に関係なく開く', (await choices(page)).options.includes('SRC系'));
			await page.keyboard.press('Escape');
			await page.evaluate((value) => {
				const { enhanced } = window.app.plugins.plugins['bases-enhanced'];
				const definition = enhanced.settings.selectProperties.find(({ folder }) => folder === 'Mail');
				enhanced.saveSelectDefinition({ ...definition, options: [...definition.options, value] });
			}, longValue);
			const heightOf = () => cell(page, 'm4', 'note.category').evaluate((element) => element.offsetHeight);
			const low = await heightOf();
			await cell(page, 'm4', 'note.category').click();
			await page.locator('.be-select-menu__item', { hasText: 'とても長い' }).click();
			await wait(page, 900);
			check('長い値を選ぶと行が高くなる', await heightOf() > low && !(await badRows(page)).length, { low, now: await heightOf(), bad: await badRows(page) });
			await page.locator('.be-pagination__button').last().click().catch(() => undefined);
			await wait(page, 600);
			const second = (await names(page))[0];
			await cell(page, second, 'note.category').click();
			check('2ページ目でも正しいノートの選択肢', (await choices(page)).options.length > 1, second);
			await page.locator('.be-select-menu__item', { hasText: 'その他' }).click();
			await wait(page, 700);
			check('2ページ目の変更を正しいノートに保存', (await app.read(`Mail/${second}.md`)).includes('category: その他'), second);

			// A folder that is renamed keeps its choices.
			await page.evaluate(() => window.app.fileManager.renameFile(window.app.vault.getFolderByPath('Mail'), '受信メール'));
			await wait(page, 900);
			await open(page, '全体.base');
			await cell(page, 'm1', 'note.category').click();
			check('フォルダ名を変更しても選択肢を維持', (await choices(page)).options.includes('SRC系'), await choices(page));

			// Off at once, with the list open; on again without doing it twice.
			await plugin(false);
			check('機能を無効にするとメニューも消える', await page.locator('.be-select-menu').count() === 0);
			await cell(page, 'm1', 'note.category').click();
			await wait(page, 200);
			check('無効にした直後は標準の編集', await page.locator('.be-select-menu').count() === 0 && await page.evaluate(() => document.activeElement.isContentEditable));
			await page.keyboard.press('Escape');
			await plugin(true);
			for (let count = 0; count < 3; count += 1) {
				await page.evaluate(async () => {
					await window.app.plugins.disablePlugin('bases-enhanced');
					await window.app.plugins.enablePlugin('bases-enhanced');
				});
			}
			await wait(page, 900);
			await cell(page, 'm1', 'note.category').click();
			check('プラグインの再有効化後もメニューは1つ', await page.locator('.be-select-menu').count() === 1);
			await page.evaluate(() => window.app.plugins.disablePlugin('bases-enhanced'));
			await wait(page, 400);
			check('プラグイン無効化で何も残らない', await page.locator('[class*="be-select"]').count() === 0);
			await cell(page, 'm1', 'note.category').click();
			await wait(page, 200);
			check('プラグイン無効化の直後は標準の編集', await page.evaluate(() => document.activeElement.isContentEditable));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	/** A window of its own, and places where Obsidian's own editing stays. */
	async selectPlaces() {
		const files = selectFiles();
		files['図.canvas'] = JSON.stringify({ nodes: [
			{ id: 'base', type: 'file', file: '全体.base', x: 0, y: 0, width: 900, height: 500 },
		], edges: [] });
		const app = await launch({ files, pluginData: { 'bases-enhanced': selectData } });
		const { page } = app;
		try {
			await open(page, '全体.base');
			const opened = page.context().waitForEvent('page', { timeout: 8000 });
			await page.evaluate(async () => {
				await window.app.workspace.openPopoutLeaf().openFile(window.app.vault.getFileByPath('Mail.base'));
			});
			const other = await opened;
			await other.waitForSelector('.bases-tbody .bases-tr');
			await wait(other, 900);
			await cell(other, 'm1', 'note.category').click();
			check('別ウィンドウの表でも選択肢を表示', (await choices(other)).options.includes('SRC系') && await page.locator('.be-select-menu').count() === 0);
			await other.locator('.be-select-menu__item', { hasText: 'SRC系' }).click();
			await wait(page, 900);
			check('別ウィンドウから保存し、元のウィンドウにも反映', (await app.read('Mail/m1.md')).includes('category: SRC系') && (await cell(page, 'm1', 'note.category').innerText()).trim() === 'SRC系');
			await cell(other, 'm2', 'note.category').click();
			await page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].enhanced.setFeature('propertySelect', false));
			await wait(other, 300);
			check('無効にすると別ウィンドウのメニューも消える', await other.locator('.be-select-menu').count() === 0);
			await cell(other, 'm1', 'note.category').click();
			await wait(other, 200);
			check('別ウィンドウも標準の編集に戻る', await other.locator('.be-select-menu').count() === 0 && await other.evaluate(() => document.activeElement.isContentEditable));
			await other.keyboard.press('Escape');
			await page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].enhanced.setFeature('propertySelect', true));
			await other.close();
			await wait(page, 600);
			await cell(page, 'm2', 'note.category').click();
			check('別ウィンドウを閉じた後も使える', await page.locator('.be-select-menu').count() === 1);
			await page.keyboard.press('Escape');

			await page.evaluate(async () => {
				await window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath('図.canvas'));
			});
			await page.waitForSelector('.canvas-node .bases-tbody .bases-tr', { timeout: 8000 });
			await wait(page, 1000);
			// The first click selects the card, the next one goes to what is in it.
			await page.locator('.canvas-node').first().dblclick({ position: { x: 700, y: 440 } });
			await wait(page, 600);
			await cell(page, 'm2', 'note.category').click();
			await wait(page, 400);
			check('キャンバス内のBaseでも選択肢を表示', (await choices(page)).options.includes('SRC系'));
			await page.locator('.be-select-menu__item', { hasText: 'その他' }).click();
			await wait(page, 800);
			check('キャンバス内のBaseから保存', (await app.read('Mail/m2.md')).includes('category: その他'));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	async selectForm() {
		const app = await launch({ files: selectFiles() });
		const { page } = app;
		const stored = () => page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].enhanced.settings.selectProperties);
		const headerMenu = async (name) => {
			await page.locator('.bases-thead .bases-td', { hasText: name }).first().click({ button: 'right' });
			await wait(page, 400);
			return page.$$eval('.menu .menu-item-title', (items) => items.map((item) => item.textContent));
		};
		const pick = (title) => page.locator('.menu .menu-item', { hasText: title }).click();
		try {
			await open(page, 'Mail.base');
			const first = await headerMenu('category');
			check('見出しのメニューに「設定」だけを追加', first.filter((title) => title.includes('選択')).join() === '選択式プロパティに設定…', first);
			await pick('選択式プロパティに設定');
			const form = page.locator('.be-select-modal');
			await form.waitFor();
			check('プロパティ名とフォルダを自動で入力', await form.locator('[data-be-field="property"]').inputValue() === 'category' && await form.locator('[data-be-field="folder"]').inputValue() === 'Mail');
			await form.getByRole('button', { name: '既存の値を取り込む' }).click();
			const options = () => form.locator('.be-options__row [data-part="text"]').evaluateAll((inputs) => inputs.map((input) => input.value));
			check('既存の値を取り込む', (await options()).join() === 'HU300系,その他', await options());
			await form.locator('[data-part="add"]').fill('SRC系');
			await form.locator('[data-part="add"]').press('Enter');
			await form.locator('[data-part="add"]').fill('SRC系');
			await form.locator('[data-part="add"]').press('Enter');
			check('重複は追加しない', (await options()).length === 3 && (await form.locator('.be-options__message').innerText()).includes('すでにあります'));
			await form.locator('[data-part="add"]').fill('');
			await form.getByRole('button', { name: '「SRC系」を上へ移動' }).click();
			await form.getByRole('button', { name: '「SRC系」を上へ移動' }).click();
			check('並べ替え', (await options()).join() === 'SRC系,HU300系,その他', await options());
			await shot(page, 'select-form');
			await form.getByRole('button', { name: '一括編集' }).click();
			await form.locator('textarea').fill('SRC系\nHU300系\n\nSRC系\nDX・IT・AI\n');
			await form.getByRole('button', { name: '一覧で編集' }).click();
			check('1行1項目の一括編集', (await options()).join() === 'SRC系,HU300系,DX・IT・AI', await options());
			await form.getByRole('button', { name: '保存' }).click();
			const [saved] = await stored();
			check('設定を保存', saved.property === 'category' && saved.folder === 'Mail' && saved.options.length === 3, saved);
			await cell(page, 'm1', 'note.category').click();
			check('保存するとすぐ使える', (await choices(page)).options.includes('DX・IT・AI'));
			await page.keyboard.press('Escape');
			const second = await headerMenu('category');
			check('設定後は「編集」と「解除」', second.filter((title) => title.includes('選択')).join() === '選択肢を編集…,選択式プロパティを解除…', second);
			await pick('選択肢を編集');
			await form.waitFor();
			await form.getByRole('button', { name: '「HU300系」を削除' }).click();
			await form.getByRole('button', { name: '保存' }).click();
			await wait(page, 400);
			check('選択肢を削除しても既存の値は残る', (await app.read('Mail/m1.md')).includes('category: HU300系') && (await cell(page, 'm1', 'note.category').innerText()).trim() === 'HU300系');
			await headerMenu('category');
			await pick('選択式プロパティを解除');
			await page.locator('.modal .mod-warning').click();
			check('解除', !(await stored()).length);
			await cell(page, 'm1', 'note.category').click();
			await wait(page, 200);
			check('解除後は標準の編集', await page.evaluate(() => document.activeElement.isContentEditable));
			await page.keyboard.press('Escape');
			const file = await headerMenu('name');
			check('ノートのプロパティではない列には出さない', !file.some((title) => title.includes('選択式')), file);
			await page.keyboard.press('Escape');

			// The settings.
			const settings = await openSettings(page);
			await settings.getByText('選択式プロパティ', { exact: true }).first().scrollIntoViewIfNeeded();
			await settings.locator('.setting-item-heading, .setting-group', { hasText: '登録したプロパティ' }).last().locator('.clickable-icon, button').first().click();
			await wait(page, 500);
			const holder = await form.count() ? page : settings;
			const dialog = holder.locator('.be-select-modal');
			await dialog.locator('[data-be-field="property"]').fill('重要');
			await wait(holder, 300);
			await holder.locator('.suggestion-item', { hasText: '重要度' }).click();
			await dialog.locator('select').first().selectOption('folder');
			await dialog.locator('[data-be-field="folder"]').fill('ない');
			await dialog.locator('[data-part="add"]').fill('1');
			await dialog.getByRole('button', { name: '保存' }).click();
			check('存在しないフォルダは保存しない', (await dialog.locator('.be-select-error').innerText()).includes('見つかりません'));
			await dialog.locator('[data-be-field="folder"]').fill('FM');
			await wait(holder, 300);
			await holder.locator('.suggestion-item', { hasText: 'FMEA' }).click();
			await dialog.getByRole('button', { name: '保存' }).click();
			await wait(page, 500);
			const [made] = await stored();
			check('設定画面から候補を選んで追加', made?.property === '重要度' && made.folder === 'FMEA' && made.options.join() === '1', made);
			check('設定画面に一覧を表示', (await settings.locator('body').innerText()).includes('重要度 — FMEA(サブフォルダを含む)'));
			await settings.getByText('重要度 — FMEA').scrollIntoViewIfNeeded();
			await shot(settings, 'select-settings');
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	/** One value for a list property. */
	async selectMode() {
		const app = await launch({ files: modeFiles(), dark: process.env.DARK === '1' });
		let { page } = app;
		const S = 'note.状態';
		const settingsNow = () => page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].enhanced.settings);
		const headerMenu = async (name) => {
			await page.locator('.bases-thead .bases-td', { hasText: name }).first().click({ button: 'right' });
			await wait(page, 400);
			return page.$$eval('.menu .menu-item', (items) => items.map((item) => [item.querySelector('.menu-item-title')?.textContent, item.classList.contains('mod-checked') || Boolean(item.querySelector('.menu-item-icon.mod-checked'))]));
		};
		const pick = (title) => page.locator('.menu .menu-item', { hasText: title }).click();
		const pills = (name, property = S) => cell(page, name, property).locator('.multi-select-pill-content').allInnerTexts();
		const color = (name, text) => cell(page, name, S).locator('.multi-select-pill', { hasText: text }).evaluate((pill) => getComputedStyle(pill).backgroundColor);
		const item = (text) => page.locator('.be-select-menu__item', { hasText: text });
		// Beside the pills: a pill has actions of its own.
		const openMenu = async (name) => {
			const box = await cell(page, name, S).boundingBox();
			await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2);
			await wait(page, 200);
		};
		try {
			if (process.env.BODY_CLASS) await page.evaluate((name) => document.body.classList.add(name), process.env.BODY_CLASS);
			await open(page, '作業.base');
			const blue = await color('w1', '進行中');
			const green = await color('w4', '完了');
			check('値ごとに色が付いている(前提)', blue !== green, { blue, green });
			await openMenu('w1');
			check('初期状態は標準の編集', await page.locator('.be-select-menu').count() === 0);
			await page.keyboard.press('Escape');
			await page.keyboard.press('Escape');

			const text = await headerMenu('メモ');
			check('リスト型でない列には選択方式を出さない', !text.some(([title]) => title?.startsWith('選択方式')), text);
			await page.keyboard.press('Escape');
			const first = await headerMenu('状態');
			await shot(page, 'mode-menu');
			check('初期状態は複数選択', first.filter(([title]) => title?.startsWith('選択方式')).map(([title, on]) => `${title}=${on}`).join() === '選択方式: 単一選択=false,選択方式: 複数選択=true', first);

			// Notes with several values: nothing changes without an answer.
			await pick('選択方式: 単一選択');
			let dialog = page.locator('.be-select-modal');
			await dialog.waitFor();
			check('複数の値があるノートだけを表示', (await dialog.locator('.be-keep-item__note > div:first-child').allInnerTexts()).join() === 'w2,w3');
			await dialog.getByRole('button', { name: 'キャンセル' }).click();
			check('キャンセルすると複数選択のまま', !Object.keys((await settingsNow()).selectionModes).length && await app.read('作業/w2.md') === modeFiles()['作業/w2.md']);
			await headerMenu('状態');
			await pick('選択方式: 単一選択');
			await dialog.locator('.be-keep-item select').first().selectOption({ label: '完了' });
			await shot(page, 'mode-keep');
			const moreShown = await dialog.getByRole('button', { name: 'さらに表示' }).count();
			await dialog.getByRole('button', { name: '単一選択に変更' }).click();
			await wait(page, 900);
			check('選んだ値だけを残し、ほかの項目は無変更', await app.read('作業/w2.md') === modeFiles()['作業/w2.md'].replace('  - 進行中\n', ''), await app.read('作業/w2.md'));
			check('「あとで選ぶ」のノートは無変更', await app.read('作業/w3.md') === modeFiles()['作業/w3.md']);
			const notice = (await page.locator('.notice').allInnerTexts()).join();
			check('結果を件数で通知', notice.includes('1 件のノートの値を1つに') && notice.includes('1 件のノートには、複数の値'), notice);
			const backup = await page.evaluate(async () => {
				const { adapter } = window.app.vault;
				const { folders } = await adapter.list('.obsidian/plugins/bases-enhanced/backups');
				return JSON.parse(await adapter.read(`${folders[0]}/property-values.json`));
			});
			check('変更前の値をバックアップ', JSON.stringify(backup) === JSON.stringify({ property: '状態', values: { '作業/w2.md': ['進行中', '完了'] } }), backup);

			check('全件を表示したら「さらに表示」は出さない', !moreShown);

			// Many notes at once.
			await page.evaluate(() => { window.app.plugins.plugins['bases-enhanced'].selectActions.setMode('区分', 'single'); });
			await dialog.locator('[data-be-field="keep-all"]').selectOption({ label: '最後の値を残す' });
			await dialog.locator('.be-keep-item select').nth(1).selectOption({ label: 'A' });
			await dialog.locator('.be-keep-item select').nth(2).selectOption({ label: 'あとで選ぶ' });
			await dialog.getByRole('button', { name: 'さらに表示(残り 20 件)' }).click();
			check('多数のノートは分けて表示', await dialog.locator('.be-keep-item').count() === 120 && !await dialog.getByRole('button', { name: 'さらに表示' }).count());
			await dialog.getByRole('button', { name: '単一選択に変更' }).click();
			await page.locator('.notice', { hasText: '119 件のノートの値を1つに' }).waitFor({ timeout: 20000 });
			const many = await Promise.all([1, 2, 3, 120].map((index) => app.read(`大量/n${index}.md`)));
			check('まとめて指定し、ノートごとに変更', many.map((content) => content.match(/ {2}- ./g).map((line) => line.at(-1)).join('')).join() === 'C,A,ABC,C', many);
			await page.evaluate(() => { window.app.plugins.plugins['bases-enhanced'].selectActions.setMode('区分', 'multiple'); });

			// Choosing.
			await openMenu('w1');
			const list = await choices(page);
			check('ノートで使われている値を選択肢に表示', ['進行中', '完了', '未着手', '保留', '未入力にする'].every((value) => list.options.includes(value)) && list.checked.join() === '進行中', list);
			const colors = await menuColors(page);
			check('メニューの文字色と背景色が異なる', colors.every(([front, back]) => front !== back), colors);
			await shot(page, `mode-choose${process.env.DARK === '1' ? '-dark' : ''}`);
			await item('完了').click();
			await wait(page, 700);
			check('値を置き換えて閉じる', await page.locator('.be-select-menu').count() === 0 && (await pills('w1')).join() === '完了', await pills('w1'));
			check('要素1件のリストで保存', await app.read('作業/w1.md') === modeFiles()['作業/w1.md'].replace('進行中', '完了'), await app.read('作業/w1.md'));
			check('置き換えた値の色を維持', await color('w1', '完了') === green, await color('w1', '完了'));
			await page.keyboard.press('Control+z');
			await wait(page, 700);
			check('表の「元に戻す」で戻せる', (await pills('w1')).join() === '進行中' && await color('w1', '進行中') === blue, await pills('w1'));
			await openMenu('w1');
			await page.keyboard.type('レビュー中');
			await page.keyboard.press('Enter');
			await wait(page, 700);
			check('新しい値を追加', (await pills('w1')).join() === 'レビュー中', await pills('w1'));
			await openMenu('w1');
			await item('未入力にする').click();
			await wait(page, 700);
			check('値を解除', !(await pills('w1')).length && !(await app.read('作業/w1.md')).includes('レビュー中'), await app.read('作業/w1.md'));
			await openMenu('w1');
			await item('進行中').click();
			await wait(page, 700);
			check('未入力から選んでもリストで保存', await app.read('作業/w1.md') === modeFiles()['作業/w1.md'], await app.read('作業/w1.md'));
			await openMenu('w3');
			check('残っている複数の値を両方表示', (await choices(page)).checked.length === 2, await choices(page));
			await item('保留').click();
			await wait(page, 700);
			check('残っている値の片方を選ぶと1つになる', (await pills('w3')).join() === '保留', await pills('w3'));
			await cell(page, 'w4', S).locator('.multi-select-pill').hover();
			await cell(page, 'w4', S).locator('.multi-select-pill-remove-button').click();
			await wait(page, 700);
			check('ラベルの×で解除', !(await pills('w4')).length, await pills('w4'));
			await openMenu('w4');
			check('どのノートも使わなくなった新しい値も選べる', (await choices(page)).options.includes('レビュー中'), await choices(page));
			await item('完了').click();
			await wait(page, 700);
			check('ほかのリスト型は複数の値のまま', (await pills('w2', 'note.担当者')).join() === '佐藤,鈴木' && Object.keys((await settingsNow()).selectionModes).join() === '状態');

			// Other Bases, after a restart.
			await wait(page, 500);
			page = await app.restart();
			dialog = page.locator('.be-select-modal');
			if (process.env.BODY_CLASS) await page.evaluate((name) => document.body.classList.add(name), process.env.BODY_CLASS);
			await open(page, '作業2.base');
			check('並べ替えが働く', new Set(await names(page)).size === 4 && (await pills('w2')).join() === '完了', await names(page));
			await openMenu('w2');
			check('再起動後、別のBaseでも単一選択', (await choices(page)).checked.join() === '完了', await choices(page));
			await page.keyboard.press('Escape');
			await open(page, '分類.base');
			const groups = () => page.$$eval('.bases-group-heading', (headings) => headings.map((heading) => heading.textContent));
			check('フィルターとグループ化が働く', (await names(page)).slice().sort().join() === 'w2,w4' && (await groups()).length === 1, { names: await names(page), groups: await groups() });
			await openMenu('w4');
			await item('進行中').click();
			await wait(page, 900);
			check('値の変更がフィルターに反映', (await names(page)).join() === 'w2', await names(page));

			// The properties of a note.
			await page.evaluate(async () => window.app.workspace.getLeaf().openFile(window.app.vault.getFileByPath('作業/w2.md')));
			await wait(page, 900);
			const value = await page.locator('.workspace-leaf.mod-active .metadata-property[data-property-key="状態"] .metadata-property-value').boundingBox();
			await page.mouse.click(value.x + value.width - 10, value.y + value.height / 2);
			await wait(page, 300);
			await item('進行中').click();
			await wait(page, 900);
			check('ノートのプロパティでも置き換え', (await app.read('作業/w2.md')).includes('状態:\n  - 進行中\n担当者'), await app.read('作業/w2.md'));

			// Back again, through the form.
			await open(page, '作業.base');
			await headerMenu('状態');
			await pick('選択肢を編集');
			const mode = dialog.locator('[data-be-field="mode"]');
			check('フォームに現在の選択方式を表示', await mode.inputValue() === 'single');
			await dialog.locator('[data-be-field="property"]').fill('メモ');
			check('リスト型でないプロパティでは選択方式を隠す', !await mode.isVisible());
			await dialog.locator('[data-be-field="property"]').fill('状態');
			await mode.scrollIntoViewIfNeeded();
			await shot(page, 'mode-form');
			await mode.selectOption('multiple');
			await dialog.getByRole('button', { name: '保存' }).click();
			await wait(page, 500);
			const saved = await settingsNow();
			check('フォームから複数選択に戻す', !Object.keys(saved.selectionModes).length && saved.selectProperties.length === 1, saved.selectionModes);
			await openMenu('w3');
			await item('進行中').click();
			await wait(page, 700);
			check('複数選択では従来どおり追加し、開いたまま', await page.locator('.be-select-menu').count() === 1 && (await pills('w3')).join() === '保留,進行中', await pills('w3'));
			await page.keyboard.press('Escape');
			check('切り替えても色を維持', await color('w3', '進行中') === blue && (await app.read('作業.base')).includes('color: blue'));

			await headerMenu('状態');
			await pick('選択式プロパティを解除');
			await page.locator('.modal .mod-warning').click();
			await headerMenu('担当者');
			await pick('選択方式: 単一選択');
			await dialog.getByRole('button', { name: '単一選択に変更' }).click();
			await wait(page, 500);
			await headerMenu('担当者');
			await pick('選択方式: 複数選択');
			check('列のメニューから戻すと、選択肢の自動登録も取り消す', !(await settingsNow()).selectProperties.length && !Object.keys((await settingsNow()).selectionModes).length, await settingsNow());
			await page.evaluate(() => window.app.plugins.plugins['bases-enhanced'].enhanced.update({ selectProperties: [], selectionModes: { 状態: 'single' } }));
			const settings = await openSettings(page);
			await settings.getByText('単一選択。ノートで使われている値').scrollIntoViewIfNeeded();
			await shot(settings, 'mode-settings');
			check('設定画面の一覧に表示', (await settings.locator('body').innerText()).includes('単一選択。ノートで使われている値を選択肢として表示します。'));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},

	/** CUSTOM_SELECTORS: a folder with the built Custom Selectors plugin. */
	async selectors() {
		const folder = process.env.CUSTOM_SELECTORS;
		if (!folder) return console.log('SKIP  Custom Selectorsからの移行(CUSTOM_SELECTORS 未指定)');
		const source = { selectors: [{ name: 'category', options: ['設計', '調査'], defaultFirst: true }, { name: 'selector.', options: [], defaultFirst: false }] };
		const app = await launch({ files: selectFiles(), otherPlugins: [folder], pluginData: { 'custom-selectors': source } });
		const { page } = app;
		try {
			await open(page, 'Tasks.base');
			check('Custom Selectorsの要素が表にある(前提)', await page.locator('.custom-selectors-plugin-select').count() > 0);
			check('競合を通知', (await page.locator('.notice').allInnerTexts()).some((text) => text.includes('Custom Selectors が有効')), await page.locator('.notice').allInnerTexts());
			const original = await app.read('.obsidian/plugins/custom-selectors/data.json');
			const settings = await openSettings(page);
			await settings.getByRole('button', { name: '範囲を選ぶ' }).click();
			await wait(page, 500);
			const holder = await page.locator('.be-select-modal').count() ? page : settings;
			const dialog = holder.locator('.be-select-modal');
			await dialog.locator('select').first().selectOption('folder');
			await dialog.locator('[data-be-field="folder"]').fill('Tas');
			await wait(holder, 300);
			await holder.locator('.suggestion-item', { hasText: /^Tasks$/ }).click();
			await shot(holder, 'select-migration');
			await dialog.getByRole('button', { name: '引き継ぐ' }).click();
			await wait(page, 900);
			const data = JSON.parse(await app.read('.obsidian/plugins/bases-enhanced/data.json')).enhanced;
			check('範囲を指定して移行', data.selectProperties.length === 1 && data.selectProperties[0].folder === 'Tasks' && data.selectProperties[0].options.join() === '設計,調査', data);
			check('移行前のバックアップ', (await app.read(`${data.migrations['custom-selectors'].backup}/custom-selectors.json`)) === original);
			check('元の設定ファイルは無変更', await app.read('.obsidian/plugins/custom-selectors/data.json') === original);
			check('結果を表示', (await settings.locator('body').innerText()).includes('1 件のプロパティの選択肢を引き継ぎました'));
			await settings.getByRole('button', { name: 'Custom Selectors を無効にする' }).click();
			await wait(page, 1500);
			await page.evaluate(() => window.app.setting.close());
			check('無効化すると表の残留要素も消える', await page.locator('.custom-selectors-plugin-select').count() === 0);
			await cell(page, 't1', 'note.category').click();
			check('再起動せずに引き継いだ選択肢を使える', (await choices(page)).options.slice(0, 2).join() === '設計,調査', await choices(page));
			check('エラーなし', !app.errors.length, app.errors);
		} finally { await app.close(); }
	},
};

/** A cell of the row whose first column has this name. */
function cell(page, note, property) {
	return page.locator('.bases-tbody .bases-tr', { has: page.locator('.bases-td[data-property="file.name"]', { hasText: new RegExp(`^\\s*${note}\\s*$`) }) }).locator(`.bases-td[data-property="${property}"]`);
}

async function choices(page) {
	return page.evaluate(() => {
		const items = [...document.querySelectorAll('.be-select-menu [role="option"]')];
		return {
			options: items.map((item) => item.textContent),
			checked: items.filter((item) => item.getAttribute('aria-selected') === 'true').map((item) => item.textContent),
		};
	});
}

/** Text and background of the highlighted item and of another one. */
function menuColors(page) {
	return page.evaluate(() => ['.is-selected', ':not(.is-selected)'].map((state) => {
		const item = document.querySelector(`.be-select-menu__item${state}`);
		let back = 'rgba(0, 0, 0, 0)';
		for (let element = item; element && /^rgba\(.*, 0\)$/.test(back); element = element.parentElement) back = getComputedStyle(element).backgroundColor;
		return [getComputedStyle(item.querySelector('.be-select-menu__text')).color, back];
	}));
}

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
		check(`${name} を最後まで実行`, false, String(error).slice(0, 1500));
	}
}
console.log(`\n${results.filter(Boolean).length} / ${results.length} passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
