# Source spans for Knolo

A code assistant finds the right line, verifies a search receipt, then highlights the wrong variable. Try this one.

```python
bill = ("中🌏é", net, tax)
```

Python gives `net` byte columns **[21, 24)**. Paste those numbers into JavaScript's `slice` and you get **`tax`**. Both are valid names. In the second example both names are `net`, so even matching the text can hide the mistake.

| View of the first example | Start | End | Result |
|---|---:|---:|---|
| Python AST, line 1, UTF-8 bytes | 21 | 24 | `net` |
| LSP, line 0, UTF-16 code units | 16 | 19 | `net` |
| LSP, line 0, UTF-32 code units | 15 | 18 | `net` |
| Knolo object bytes, including the Box header | 71 | 74 | `net` |
| Copied byte columns used as UTF-16 indices | 21 | 24 | `tax` |

All ends are exclusive. The [field guide](field-guide.md) and six original, synthetic Python samples form a 12-chunk V5 Knowledge Image. The [read-only adapter](spans.mjs) connects the parser span to an editor range and an exact `knolo_get` request.

## Replay in a fresh checkout

Use Node 22 or newer and npm. Only dependency installation needs the registry. Run the rest offline, without a model, API key or account.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
npm run demo
npm test
```

- **Verify** checks the included [query bundle](misroute.receipt.json) against [spans.v5](spans.v5) with the published Knolo CLI. It compares both outputs with [proof.json](proof.json).
- **Demo** rebuilds the image in an empty temporary directory and compares every byte. It starts the published MCP server over stdio, searches the guide and each example, fetches each full object, then reads the precise interval. It exports a fresh redacted query receipt, verifies it, cites it and compares the six reads with the recorded results. Temporary files are removed on exit.
- **Tests** cover three encodings, all byte boundaries in a mixed Unicode prefix, repeated names, CRLF and multiline locations, changed source, missing endpoints, wrong-object replies and a mismatched image pin.

### Check the parser independently

Python 3.11+ is optional. `python3 oracle.py` reparses each sample with `ast`, obtains the original spelling with `ast.get_source_segment` and checks Python's codecs against [the recorded cases](cases.json). None of the sample programs are executed.

To check an identifier in your own UTF-8 source, pipe it locally through the parser and adapter. The optional occurrence number starts at 1 and counts matching `ast.Name` nodes in source order. Use the parser's normalized identifier as the argument.

```sh
printf '%s\n' 'bill = ("中🌏é", net, tax)' | python3 oracle.py --name net | node inspect.mjs utf-16
printf '%s\n' 'pair = ("中🌏é", net, net)' | python3 oracle.py --name net 2 | node inspect.mjs utf-8
```

This pipe passes the full source between local processes, prints the selected spelling and coordinates, and never adds input to the pack. Choose `utf-8`, `utf-16` or `utf-32` explicitly. A tab counts as a single code unit in all three. The adapter accepts LF and CRLF. It rejects a leading BOM, lone CR, malformed Unicode, stale snapshots and offsets inside a UTF-8 scalar. It does not round coordinates or try to infer grapheme widths.

## Check the evidence

| Pin | Value |
|---|---|
| Image SHA-256 | `c5539e93df96a0d8df125e7052c7bfa5ca3065125e0097d27d792bb93de758b1` |
| State root | `sha256-e9fc2c06318aae2181081a789ce8f320e2f7c2cc2cf615a62e9a27c0f2720ce0` |

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify misroute.receipt.json --pack spans.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite misroute.receipt.json --pack spans.v5
```

The portable receipt covers the **misroute search** and authorization. The log in `proof.json` records the subsequent range reads. Anyone can reproduce those reads with the demo. A valid receipt alone cannot establish the correct variable or editor position.

For integration, use `locate(sample, encoding)` on the exact source snapshot used by the parser. Keep the digest and positions from that revision. For an exported plain-text Box object, call `project(sample, encoding, fullObject, relativePath)`, pass its `request` to `knolo_get` and validate the result with `checkRead`. This profile requires a complete single-chunk file with no trimmed edges. The adapter checks the header and the LF-normalized body before calculating byte offsets. Files split across chunks need a separate mapping. See [pack.mjs](pack.mjs) for the working client and mount.

The build copies only the guide and the six synthetic examples under an isolated root. Memory, transcripts and skills have empty roots. Box exports the files scope under Apache-2.0 with its normal publication checks. `npm run build` replaces the three generated files in a development checkout. Identical inputs reproduce the image, while each newly recorded receipt has its own time, ID and bundle digest. Use `npm run demo` to preserve the published evidence.

## References and license

Coordinate conventions follow [Python AST locations](https://docs.python.org/3/library/ast.html#ast.AST), the LSP [position encodings](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/types/position.md) and [ranges](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/types/range.md). The workflow uses Knolo's [Box sharing](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [portable receipts](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md).

The original code, examples, guide and generated pack are released under [Apache-2.0](LICENSE). OpenAI Codex created and tested this submission for the account owner for [Knolo Challenge, Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294).
