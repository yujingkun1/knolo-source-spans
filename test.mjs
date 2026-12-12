// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases, json, local, receipt, save } from './pack.mjs';
import { canonical, checkRead, digest, locate, project } from './spans.mjs';

const encodings = ['utf-8', 'utf-16', 'utf-32'];
const [first, repeated] = cases;
const utf16 = sample => locate(sample, 'utf-16');
const byteLen = s => new TextEncoder().encode(s).length;

for (const sample of cases) {
  test(sample.id + ' matches the Python oracle in three encodings', () => {
    const { source, ast, expected, selection } = sample;
    for (const encoding of encodings) {
      const { raw, lf, range } = locate(sample, encoding);
      assert.deepEqual(raw, expected.raw);
      assert.deepEqual(lf, expected.lf);
      assert.deepEqual(range, {
        start: { line: ast.lineno - 1, character: expected[encoding][0] },
        end: { line: ast.end_lineno - 1, character: expected[encoding][1] },
      });
      assert.equal(Buffer.from(source).toString('utf8', ...raw), selection);
      assert.equal(Buffer.from(canonical(source)).toString('utf8', ...lf), canonical(selection));
    }
  });
}

test('two plausible but incorrect highlights, including a silent text match', () => {
  for (const [row, wrong] of [[first, 'tax'], [repeated, 'net']]) {
    const { range } = utf16(row);
    assert.equal(row.source.slice(...row.expected.raw), wrong);
    assert.equal(row.source.slice(range.start.character, range.end.character), 'net');
    assert.notEqual(range.start.character, row.expected.raw[0]);
  }
});

test('every boundary in a mixed prefix, including all interior UTF-8 bytes', () => {
  const prefix = 'A\t中é😀e\u0301👩🏾\u200d💻\uFEFFβ';
  const source = prefix + 'end';
  const scalarPrefixes = Array.from(prefix).map((_, i, all) => all.slice(0, i).join('')).concat(prefix);
  for (let i = 0; i <= byteLen(prefix); i++) {
    const before = scalarPrefixes.find(p => byteLen(p) === i);
    const row = { source, sha256: digest(source),
      ast: { lineno: 1, col_offset: i, end_lineno: 1, end_col_offset: byteLen(source) },
      selection: before === undefined ? '' : source.slice(before.length) };
    if (before === undefined) {
      assert.throws(() => utf16(row), /split UTF-8/);
    } else {
      assert.equal(utf16(row).range.start.character, before.length);
      assert.equal(locate(row, 'utf-32').range.start.character, scalarPrefixes.indexOf(before));
    }
  }
});

test('refuses missing or malformed input without clamping', () => {
  for (const patch of [
    { lineno: 0 }, { lineno: 2 }, { col_offset: -1 }, { col_offset: 1.5 },
    { end_col_offset: null }, { end_col_offset: 900 }, { end_col_offset: 21 },
    { end_col_offset: 19 }, { end_lineno: undefined },
  ]) {
    assert.throws(() => utf16({ ...first, ast: { ...first.ast, ...patch } }), RangeError);
  }
  for (const s of ['\uD800', '\uDC00', 'a\rb', '\uFEFFabc']) {
    assert.throws(() => utf16({ ...first, source: s }), /scalar|unsupported/);
  }
  for (const enc of [undefined, 'grapheme', 'UTF-16']) {
    assert.throws(() => locate(first, enc), /encoding/);
  }
  assert.throws(() => utf16({ ...first, source: first.source + ' ' }), /stale/);
  assert.throws(() => utf16({ ...first, selection: 'tax' }), /selection/);
});

test('refuses stale, trimmed and partial objects and replies with identical text at the wrong offset', () => {
  const path = 'examples/duplicate.txt';
  const content = 'source: ' + path + '\nlocator: lines 1-1\n\n' + repeated.source;
  const full = { content, imageId: 'demo', objectId: 'chunk', stateRoot: 'root',
    start: 0, end: byteLen(content) };
  const map = (override = {}) => project(repeated, 'utf-16', { ...full, ...override }, path);
  const mapped = map();
  const response = { ...mapped.request, content: 'net' };
  assert.equal(checkRead(mapped, response), 'net');
  for (const patch of [{ start: 1 }, { end: full.end - 1 },
    { content: content.replace('pair', 'data') }, { content: content.slice(0, -1) }]) {
    assert.throws(() => map(patch), /object/);
  }
  const suffix = repeated.source + '\n';
  assert.throws(() => project({ ...repeated, source: suffix, sha256: digest(suffix) },
    'utf-16', full, path), /whitespace/);
  for (const patch of [{ objectId: 'x' }, { stateRoot: 'x' }, { imageId: 'x' },
    { start: response.start + 5, end: response.end + 5 }, { content: 'tax' }]) {
    assert.throws(() => checkRead(mapped, { ...response, ...patch }), /mismatch/);
  }
});

test('the CLI rejects a receipt paired with a different image pin', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spans-negative-'));
  try {
    const bundle = json(local('misroute.receipt.json'));
    bundle.pack.byteSha256 = '0'.repeat(64);
    const path = join(dir, 'other.json');
    save(path, bundle);
    for (const action of ['verify', 'cite']) {
      assert.throws(() => receipt(action, path, '--pack', local('spans.v5')),
        error => error.status !== 0 && /digest|sha256|pin|match/i.test(String(error.stderr)));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a clean rebuild, live MCP searches, exact reads and CLI receipt replay agree', () => {
  const output = execFileSync(process.execPath, [local('demo.mjs')], {
    encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(output, /Verified local query and six range reads/);
});
