// Checks the files of a release: versions agree, and the bundle is complete.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
const [bundle, styles, manifest, packageJson, versions] = await Promise.all([
	read('main.js'), read('styles.css'), ...['manifest.json', 'package.json', 'versions.json'].map(async (name) => JSON.parse(await read(name))),
]);
assert.equal(manifest.id, 'bases-enhanced');
assert.equal(manifest.version, packageJson.version, 'manifest.json and package.json must have the same version');
assert.equal(versions[manifest.version], manifest.minAppVersion, 'versions.json must hold this version');
for (const text of ['basesStudio', 'basesEnhanced', 'be-row-auto', 'Copyright (c) 2026 Gabriel', 'Copyright (c) 2026 Bag of Tips']) {
	assert.ok(bundle.includes(text), `"${text}" is missing from main.js`);
}
assert.ok(styles.includes('.be-row-auto'), 'styles.css is not complete');
console.log(`Bases Enhanced ${manifest.version}: ${bundle.length} bytes.`);
