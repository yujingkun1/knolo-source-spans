// SPDX-License-Identifier: Apache-2.0
// Convert Python AST source coordinates to editor ranges and Knolo object bytes.
// Read-only. Keep the parser's source digest and coordinates together.
import { createHash } from 'node:crypto';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const canonical = text => text.replaceAll('\r\n', '\n');
const width = text => Buffer.byteLength(text, 'utf8');

function requireThat(value, message) {
  if (!value) throw new RangeError(message);
}

function rowsOf(text) {
  requireThat(typeof text === 'string' && text.isWellFormed(), 'expected Unicode scalar text');
  requireThat(!text.startsWith('\uFEFF') && !/\r(?!\n)/u.test(text), 'unsupported BOM or bare CR');
  let raw = 0, lf = 0;
  return text.split('\n').map((row, index) => {
    const text = row.replace(/\r$/u, '');
    const result = { raw, lf, text, index };
    lf += width(text) + 1;
    raw += width(row) + 1;
    return result;
  });
}

// A column is a byte count from the beginning of its own line. Decode exactly
// that prefix, preserving an interior U+FEFF. Never round to a nearby token.
function boundary(rows, line, col, encoding) {
  requireThat(Number.isSafeInteger(line) && line > 0 && line <= rows.length, 'invalid line');
  const row = rows[line - 1];
  const bytes = Buffer.from(row.text);
  requireThat(Number.isSafeInteger(col) && col >= 0 && col <= bytes.length, 'invalid byte column');
  requireThat(col === bytes.length || (bytes[col] & 0xc0) !== 0x80, 'split UTF-8 scalar');
  const prefix = bytes.toString('utf8', 0, col);
  const character = encoding === 'utf-8' ? col :
    encoding === 'utf-16' ? prefix.length : Array.from(prefix).length;
  return { raw: row.raw + col, lf: row.lf + col, position: { line: row.index, character } };
}

export function locate({ source, ast, sha256, selection }, encoding) {
  requireThat(['utf-8', 'utf-16', 'utf-32'].includes(encoding), 'explicit LSP encoding required');
  const rows = rowsOf(source);
  requireThat(digest(source) === sha256, 'stale source');
  const start = boundary(rows, ast.lineno, ast.col_offset, encoding);
  const end = boundary(rows, ast.end_lineno, ast.end_col_offset, encoding);
  requireThat(start.raw < end.raw, 'empty or reversed span');
  const chosen = Buffer.from(source).toString('utf8', start.raw, end.raw);
  requireThat(chosen === selection, 'parser selection mismatch');
  return {
    raw: [start.raw, end.raw], lf: [start.lf, end.lf],
    range: { start: start.position, end: end.position },
  };
}

// This adapter only accepts an entire one-chunk Box text file. Source offsets
// never include the Box header. A different chunk layout requires a new map.
export function project(sample, encoding, full, path) {
  requireThat(/^[a-zA-Z0-9._/-]+$/u.test(path) && typeof path === 'string', 'invalid path label');
  const mapped = locate(sample, encoding);
  const body = canonical(sample.source);
  requireThat(body.trim() === body, 'edge whitespace would be lost');
  const count = body.split('\n').length;
  const header = 'source: ' + path + '\nlocator: lines 1-' + count + '\n\n';
  requireThat(full.start === 0 && full.content === header + body &&
    full.end === width(full.content), 'object is stale, incomplete or has a different layout');
  const base = width(header);
  const [start, end] = mapped.lf.map(n => base + n);
  const { imageId, objectId, stateRoot } = full;
  requireThat([imageId, objectId, stateRoot].every(s => typeof s === 'string' && s), 'missing identity');
  return { ...mapped, request: { imageId, objectId, stateRoot, start, end },
    expectedText: canonical(sample.selection) };
}

export function checkRead({ request, expectedText }, reply) {
  for (const field of ['imageId', 'objectId', 'stateRoot', 'start', 'end']) {
    requireThat(reply[field] === request[field], 'range response mismatch at ' + field);
  }
  requireThat(reply.content === expectedText, 'range text mismatch');
  return reply.content;
}
