import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const stylesheetPath = fileURLToPath(new URL('../../frontend/src/styles/navbar.css', import.meta.url));

test('navbar account name and role use a stacked, shrinkable layout', async () => {
  const stylesheet = await readFile(stylesheetPath, 'utf8');
  const metaRule = stylesheet.match(/\.navbar-user-meta\s*\{([^}]*)\}/);
  const labelRule = stylesheet.match(/\.navbar-user-meta\s*>\s*span\s*\{([^}]*)\}/);

  assert.ok(metaRule, 'expected a base style rule for navbar account metadata');
  assert.match(metaRule[1], /display:\s*flex/);
  assert.match(metaRule[1], /flex-direction:\s*column/);
  assert.ok(labelRule, 'expected a style rule for the account name and role labels');
  assert.match(labelRule[1], /min-width:\s*0/);
});
