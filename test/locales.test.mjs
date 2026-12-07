import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../src/qoder/locales/', import.meta.url));

async function load() {
  const files = (await readdir(dir)).filter(n => n.endsWith('.json')).sort();
  const out = new Map();
  for (const name of files) out.set(name, JSON.parse(await readFile(join(dir, name), 'utf8')));
  return out;
}

const holders = value => [...String(value).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

test('locales: en present and uses one key set everywhere', async () => {
  const locales = await load();
  assert.ok(locales.has('en.json'), 'en.json is the source of truth');
  const en = locales.get('en.json');
  const enKeys = Object.keys(en).sort();
  for (const [name, table] of locales) {
    assert.deepEqual(Object.keys(table).sort(), enKeys, `${name} key set differs from en.json`);
    for (const [key, value] of Object.entries(table)) {
      assert.equal(typeof value, 'string', `${name}:${key} must be a string`);
      assert.ok(value.trim().length > 0, `${name}:${key} must not be empty`);
      assert.deepEqual(holders(value), holders(en[key]), `${name}:${key} placeholder set differs from en.json`);
    }
  }
});
