import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plain } from '../../src/services/build/build.service.ts';

test('replies never say "settings" for the values at the top of the code', () => {
  assert.equal(plain('Check the prices in the settings match.'), 'Check the prices in the values at the top of the code match.');
  assert.equal(plain('Edit the SETTINGS block at the top of the script.'), 'Edit the values at the top of the code.');
  assert.equal(plain('Add your key in the Settings page.'), 'Add your key in the Settings page.');
});
