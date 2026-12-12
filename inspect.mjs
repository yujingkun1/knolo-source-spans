// SPDX-License-Identifier: Apache-2.0
// A separate entry point keeps source from stdin out of the pack and audit log.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { locate } from './spans.mjs';

try {
  const item = JSON.parse(readFileSync(0, 'utf8'));
  const encoding = process.argv[2];
  const { range, raw } = locate(item, encoding);
  assert.deepEqual(raw, item.expected.raw);
  assert.deepEqual([range.start.character, range.end.character], item.expected[encoding]);
  console.log(JSON.stringify({ encoding, range, raw, selection: item.selection }, null, 2));
} catch (error) {
  console.error('No selection. ' + error.message);
  process.exitCode = 1;
}
