// Starts a real Obsidian with a new vault and a new profile, both deleted afterwards.
//   OBSIDIAN_EXECUTABLE  the Obsidian program (required)
//   THEME_DIR            a theme folder with theme.css and manifest.json (optional)
// Needs a `playwright` that Node can find, and a display (Xvfb on a server).
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(import.meta.dirname, '../..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launch({ files, language = 'ja', pluginData = {}, otherPlugins = [], enabled = null, dark = false }) {
	const executable = process.env.OBSIDIAN_EXECUTABLE;
	if (!executable) throw new Error('Set OBSIDIAN_EXECUTABLE to the Obsidian program.');
	const directory = await mkdtemp(path.join(tmpdir(), 'bases-enhanced-'));
	const profile = path.join(directory, 'profile');
	const vault = path.join(directory, 'vault');
	const plugins = path.join(vault, '.obsidian/plugins');
	await mkdir(path.join(plugins, 'bases-enhanced'), { recursive: true });
	await mkdir(profile, { recursive: true });
	for (const name of ['main.js', 'manifest.json', 'styles.css']) await cp(path.join(ROOT, name), path.join(plugins, 'bases-enhanced', name));
	const ids = ['bases-enhanced'];
	for (const folder of otherPlugins) {
		const { id } = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8'));
		await mkdir(path.join(plugins, id), { recursive: true });
		for (const name of ['main.js', 'manifest.json', 'styles.css']) await cp(path.join(folder, name), path.join(plugins, id, name)).catch(() => undefined);
		ids.push(id);
	}
	for (const [id, data] of Object.entries(pluginData)) {
		await mkdir(path.join(plugins, id), { recursive: true });
		await writeFile(path.join(plugins, id, 'data.json'), JSON.stringify(data, null, 2));
	}
	const appearance = { theme: dark ? 'obsidian' : 'moonstone' };
	if (process.env.THEME_DIR) {
		appearance.cssTheme = JSON.parse(await readFile(path.join(process.env.THEME_DIR, 'manifest.json'), 'utf8')).name;
		const target = path.join(vault, '.obsidian/themes', appearance.cssTheme);
		await mkdir(target, { recursive: true });
		for (const name of ['theme.css', 'manifest.json']) await cp(path.join(process.env.THEME_DIR, name), path.join(target, name));
	}
	await writeFile(path.join(vault, '.obsidian/appearance.json'), JSON.stringify(appearance));
	await writeFile(path.join(vault, '.obsidian/community-plugins.json'), JSON.stringify(enabled ?? ids));
	await writeFile(path.join(profile, 'obsidian.json'), JSON.stringify({
		updateDisabled: true, vaults: { '0123456789abcdef': { path: vault, ts: Date.now(), open: true } },
	}));
	for (const [name, content] of Object.entries(files)) {
		await mkdir(path.dirname(path.join(vault, name)), { recursive: true });
		await writeFile(path.join(vault, name), content);
	}
	const errors = [];
	let child;
	let browser;
	const stop = async () => {
		await browser?.close().catch(() => undefined);
		browser = undefined;
		if (child && child.exitCode === null) {
			// The group of this run's own process, and nothing else.
			try { process.kill(-child.pid, 'SIGTERM'); } catch { /* It has ended. */ }
			await wait(1000);
			try { process.kill(-child.pid, 'SIGKILL'); } catch { /* It has ended. */ }
		}
	};
	const start = async () => {
		await rm(path.join(profile, 'DevToolsActivePort'), { force: true });
		child = spawn(executable, [
			'--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--disable-gpu',
			'--disable-background-timer-throttling', '--disable-renderer-backgrounding',
		], { stdio: 'ignore', detached: true });
		let port;
		for (let attempt = 0; attempt < 200 && !port; attempt += 1) {
			port = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').then((text) => text.split('\n')[0]).catch(() => undefined);
			await wait(100);
		}
		if (!port) throw new Error('Obsidian did not start.');
		browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
		const context = browser.contexts()[0];
		let page = context.pages()[0] ?? await context.waitForEvent('page');
		page.setDefaultTimeout(5000);
		await page.waitForFunction(() => window.app?.vault?.adapter);
		// The language is kept in the profile's local storage.
		if (await page.evaluate((value) => {
			const current = localStorage.getItem('language') ?? 'en';
			localStorage.setItem('language', value);
			return current !== value;
		}, language)) {
			await page.reload();
			await page.waitForFunction(() => window.app?.vault?.adapter);
		}
		await (await context.newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
		await wait(1500);
		// A new vault asks whether to trust its plugins.
		const trust = page.locator('.mod-trust-folder button:not(.mod-cancel)').first();
		if (await trust.isVisible()) await trust.click();
		await page.waitForFunction(() => window.app.workspace.layoutReady);
		await page.waitForFunction(() => window.app.plugins.plugins['bases-enhanced']);
		await wait(500);
		// The settings open after the plugins were trusted, in a window of their own.
		await page.evaluate(() => window.app.setting.close());
		await page.waitForFunction(() => window.activeWindow === window);
		await page.setViewportSize({ width: 1300, height: 800 });
		return page;
	};
	const page = await start().catch(async (error) => {
		await stop();
		throw error;
	});
	return {
		page, vault, errors, plugins,
		restart: async () => { await stop(); return start(); },
		read: (name) => readFile(path.join(vault, name), 'utf8'),
		close: async () => { await stop(); await rm(directory, { recursive: true, force: true }); },
	};
}
