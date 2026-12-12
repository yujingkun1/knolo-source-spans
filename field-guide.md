# Why an editor highlights a different identifier

Python AST columns count UTF-8 bytes. In an editor speaking LSP, the position encoding
can instead count UTF-16 code units or Unicode code points. In the expression
`bill = ("中🌏é", net, tax)`, byte range [21,24) selects net. At those same
numbers a UTF-16 editor selects tax. The correct UTF-16 range is [16,19).
A wrong read can look perfectly reasonable. Capture the exact source when parsing.

# Convert a Python parser range into an editor selection

Read lineno and end_lineno as one-based, then subtract one for LSP.
Read col_offset and end_col_offset as zero-based, end-exclusive byte offsets
from the beginning of their respective lines. First validate the source digest.
Decode the prefix up to each byte column independently. Refuse an endpoint
inside a multibyte sequence. For UTF-8 count prefix bytes, for UTF-16 count
16-bit units, and for UTF-32 count Unicode scalar values. Require the agreed
encoding at the adapter boundary. Keep both lines when the selection spans lines.

# Resolving a Knolo object byte range

Search first, keep the exact imageId, stateRoot and objectId, then fetch the
whole small chunk with knolo_get. Match its complete header and body. Box adds
a source and locator header, joins lines with LF and trims the edges. An
offset in the original file needs a fresh mapping into the object. In this
profile one text file occupies one chunk with no trimmed edges. Convert the
prefix to LF, count UTF-8 bytes and add the byte length of the header. Repeat
for the end. Request that interval and compare both offsets, identity and text.
If the chunk differs, is truncated or contains only a window, stop.

# Handling an identical repeated token

A text-only check can succeed at the wrong location. In
`pair = ("中🌏é", net, net)` both selections spell net. The first is the
parser target. Comparing trimmed text or searching for a matching string can
silently accept the second. Check offsets and the source revision even when
the returned text matches. Never guess which occurrence was intended.

# Unicode spelling and display width

A tab occupies one UTF-8 byte even when it renders as several columns.
A combining mark can consume a separate code point within a single displayed
glyph. Emoji joined with other code points can look like one symbol. Count
units from the original prefix, without expanding tabs or normalizing it.
Python may normalize an identifier during parsing. An AST name of Key can
come from the spelling Key. Compare against ast.get_source_segment and keep
the exact bytes. A byte-order mark needs an explicit decoding policy.

# Replay and the limits of an answer

A search receipt binds a query, its authorized result and an image pin. A
successful verification alone cannot tell which coordinate convention an
editor used, or whether a copied highlight refers to the intended token.
Recompute the mapped span, fetch its bytes and compare the selected text to
the parser output. For example, a verified search can accompany the wrong
highlight in the first example. Decline the selection when the snapshot
changed or an endpoint is missing.
