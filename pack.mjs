// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxPolicy, buildBox, exportBox } from '@knolo/box';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { checkRead, digest, project } from './spans.mjs';

export const local = name => fileURLToPath(new URL(name, import.meta.url));
export const json = path => JSON.parse(readFileSync(path, 'utf8'));
export const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
export const cases = json(local('cases.json'));
const cli = local('node_modules/@knolo/cli/bin/knolo.mjs');
const server = local('node_modules/@knolo/mcp/bin/knolo-mcp.mjs');

export async function build(dir) {
  // Explicit, isolated input. Never index the checkout, home or chat history.
  const inputs = join(dir, 'examples');
  mkdirSync(inputs);
  copyFileSync(local('field-guide.md'), join(inputs, 'guide.md'));
  for (const row of cases) {
    assert.match(row.id, /^[a-z]+$/);
    writeFileSync(join(inputs, row.id + '.txt'), row.source, { flag: 'wx' });
  }
  const config = {
    grokHome: dir, output: join(dir, 'build'), agents: ['mcp'], autoRebuild: false,
    scopes: { files: { roots: [inputs] }, skills: { roots: [] },
      transcripts: { roots: [] }, memory: { roots: [] } },
  };
  const pins = await buildBox(config);
  assert.deepEqual(Object.keys(pins.scopes), ['files']);
  assert.deepEqual(pins.skipped, []);
  const report = await exportBox({ config, scopes: ['files'], license: 'Apache-2.0',
    out: join(dir, 'shared') });
  assert.ok(report.ok, JSON.stringify(report.findings));
  assert.deepEqual(report.overrides, []);
  const { path, sha256, stateRoot, chunks } = report.images[0];
  assert.equal(digest(readFileSync(path)), sha256);
  return { image: path, pin: { sha256, stateRoot, chunks } };
}

export function receipt(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, 'receipt', ...args],
    { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }));
}

export function proof(bundle, image) {
  const verify = receipt('verify', bundle, '--pack', image);
  const cite = receipt('cite', bundle, '--pack', image);
  assert.equal(cite.bundleSha256, 'sha256-' + digest(readFileSync(bundle)));
  assert.equal(cite.pack.byteSha256, digest(readFileSync(image)));
  return { verify, cite };
}

export async function replay(dir, image, pin) {
  const config = join(dir, 'mount.json');
  const policyPath = join(dir, 'policy.json');
  const auditDir = join(dir, 'audit');
  mkdirSync(auditDir);
  save(policyPath, boxPolicy());
  save(config, { agentId: 'mcp', auditDir,
    mounts: [{ id: 'spans', path: image, sha256: pin.sha256, stateRoot: pin.stateRoot,
      agents: ['mcp'], principal: 'box:reader', policyPath }] });
  const client = new Client({ name: 'source-spans', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [server, '--config', config], cwd: dir,
    env: { HOME: dir, USERPROFILE: dir },
  });
  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    assert.ok(result.structuredContent);
    return result.structuredContent;
  }
  async function search(query) {
    const { hits } = await call('knolo_search', { query, imageIds: ['spans'] });
    assert.equal(hits.length, 1, query);
    const hit = hits[0];
    assert.equal(hit.match, 'all');
    assert.equal(hit.stateRoot, pin.stateRoot);
    return hit;
  }
  try {
    await client.connect(transport);
    const guide = await search('editor highlights');
    assert.match(guide.excerpt, /Why an editor highlights/);
    const log = [];
    let bundle;
    for (const row of cases) {
      const { imageId, objectId, stateRoot, receiptId } = await search(row.id);
      const full = await call('knolo_get', { imageId, objectId, stateRoot });
      assert.deepEqual([full.imageId, full.objectId, full.stateRoot], [imageId, objectId, stateRoot]);
      const mapped = project(row, 'utf-16', full, 'examples/' + row.id + '.txt');
      const text = checkRead(mapped, await call('knolo_get', mapped.request));
      log.push({ id: row.id, text, ...mapped });
      if (row.id === 'misroute') {
        bundle = join(dir, 'misroute.receipt.json');
        receipt('export', receiptId, '--config', config, '--redact', '--out', bundle);
        const exported = json(bundle);
        assert.equal(exported.redacted.caller, true);
        assert.equal(exported.receipt.query, row.id);
        assert.equal(exported.receipt.returned[0].objectId, objectId);
      }
    }
    assert.ok(bundle);
    return { log, bundle, ...proof(bundle, image) };
  } finally {
    await client.close();
  }
}
