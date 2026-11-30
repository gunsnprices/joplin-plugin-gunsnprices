// Checks what the Joplin plugin repository looks at: manifest fields, package name and keywords, and the
// built publish/ files (created by `npm run dist`, which `npm ci` runs through the prepare script).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string): string => readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('src/manifest.json'));
const pkg = JSON.parse(read('package.json'));

const CATEGORIES = [
	'appearance', 'developer tools', 'productivity', 'themes', 'integrations', 'viewer', 'search', 'tags', 'editor',
	'files', 'personal knowledge management',
];

describe('manifest', () => {
	it('has the required fields', () => {
		assert.equal(manifest.manifest_version, 1);
		assert.equal(manifest.id, 'com.gunsnprices.joplin');
		assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
		assert.match(manifest.app_min_version, /^\d+\.\d+/);
		assert.ok(manifest.name && manifest.description && manifest.author);
		assert.equal(manifest.homepage_url, 'https://gunsnprices.com');
		assert.equal(manifest.repository_url, 'https://github.com/gunsnprices/joplin-plugin-gunsnprices');
	});

	it('uses valid categories', () => {
		for (const c of manifest.categories) assert.ok(CATEGORIES.includes(c), c);
		assert.equal(new Set(manifest.categories).size, manifest.categories.length);
	});

	it('matches package.json', () => {
		assert.equal(manifest.version, pkg.version);
		assert.equal(pkg.name, 'joplin-plugin-gunsnprices');
		assert.ok(pkg.keywords.includes('joplin-plugin'));
		assert.deepEqual(pkg.files, ['publish']);
		assert.equal(pkg.scripts.postinstall, undefined);
	});

	it('is mentioned in the changelog', () => {
		assert.ok(read('CHANGELOG.md').includes(`## ${pkg.version} `));
	});
});

describe('publish directory', () => {
	const jpl = path.join(root, 'publish', `${manifest.id}.jpl`);
	const info = path.join(root, 'publish', `${manifest.id}.json`);

	it('has the .jpl archive and the plugin info file', () => {
		assert.ok(existsSync(jpl), `${jpl} missing: run npm run dist`);
		assert.ok(existsSync(info), `${info} missing: run npm run dist`);
		const published = JSON.parse(readFileSync(info, 'utf8'));
		assert.equal(published.id, manifest.id);
		assert.equal(published.version, manifest.version);
		assert.match(published._publish_hash, /^sha256:[0-9a-f]{64}$/);
	});

	it('bundles index.js and manifest.json with no dependencies left out', () => {
		const files = execFileSync('tar', ['-tf', jpl], { encoding: 'utf8' }).trim().split('\n').sort();
		assert.deepEqual(files, ['index.js', 'manifest.json']);
		const bundle = execFileSync('tar', ['-xOf', jpl, 'index.js'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
		assert.ok(bundle.length > 100_000, 'bundle should contain the caliber and model data');
		assert.ok(!/require\(["']gunsnprices["']\)/.test(bundle), 'gunsnprices must be bundled, not required');
		assert.ok(bundle.includes('9x19mmparabellum'));
	});
});
