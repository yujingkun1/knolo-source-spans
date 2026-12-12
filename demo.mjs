// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, cases, json, local, proof, replay, save } from './pack.mjs';
import { canonical, digest } from './spans.mjs';

const image = local('spans.v5');
const bundle = local('misroute.receipt.json');
const record = local('proof.json');

function verify() {
  const { pin, log, ...saved } = json(record);
  assert.equal(digest(readFileSync(image)), pin.sha256);
  const checked = proof(bundle, image);
  assert.deepEqual(checked, saved);
  assert.equal(checked.verify.ok, true);
  assert.equal(checked.verify.stateRoot, pin.stateRoot);
  assert.equal(checked.verify.decision, 'allow');
  const search = json(bundle).receipt;
  assert.equal(search.query, 'misroute');
  assert.equal(search.returned[0].objectId, log.find(x => x.id === 'misroute').request.objectId);
  return { pin, log, ...checked };
}

function show(log) {
  const first = cases.find(row => row.id === 'misroute');
  console.log(first.source);
  console.log('Copying Python byte columns into JS slice selects', first.source.slice(...first.expected.raw));
  console.table(log.map(({ id, text, raw, range, request }) => ({
    id, 'source bytes': raw.join('..'),
    'LSP UTF-16': [range.start, range.end].map(p => p.line + ':' + p.character).join('..'),
    'object bytes': request.start + '..' + request.end, 'knolo_get': JSON.stringify(text),
  })));
}

async function main(mode) {
  if (mode === '--verify') {
    const { verify: report, cite } = verify();
    console.log(JSON.stringify({ verify: report, cite }, null, 2));
    return;
  }
  if (mode && mode !== '--build') throw new Error('Expected --verify, --build or no arguments');
  const dir = mkdtempSync(join(tmpdir(), 'knolo-spans-'));
  try {
    const built = await build(dir);
    const saved = mode === '--build' ? null : verify();
    if (saved) {
      assert.deepEqual(built.pin, saved.pin);
      assert.deepEqual(readFileSync(built.image), readFileSync(image));
    }
    const live = await replay(dir, built.image, built.pin);
    for (const row of cases) {
      const hit = live.log.find(x => x.id === row.id);
      assert.deepEqual(hit.raw, row.expected.raw);
      assert.deepEqual(hit.lf, row.expected.lf);
      assert.deepEqual([hit.range.start.character, hit.range.end.character], row.expected['utf-16']);
      assert.equal(hit.text, canonical(row.selection));
    }
    if (saved) {
      assert.deepEqual(live.log, saved.log);
    } else {
      copyFileSync(built.image, image);
      copyFileSync(live.bundle, bundle);
      save(record, { pin: built.pin, log: live.log, verify: live.verify, cite: live.cite });
      verify();
    }
    show(live.log);
    console.log('Verified local query and six range reads. Image SHA-256', built.pin.sha256);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await main(process.argv[2]);
