"""Generate reference positions from Python's parser without executing samples."""
import ast
import hashlib
import json
import sys
from pathlib import Path

# Fixed examples. The selector is a source-order index among matching nodes.
CASES = [
    ("misroute", 'bill = ("中🌏é", net, tax)', ast.Name, "net", 0),
    ("duplicate", 'pair = ("中🌏é", net, net)', ast.Name, "net", 0),
    ("decomposed", 'def f():\r\n\treturn ("e\u0301📎", 长度)', ast.Name, "长度", 0),
    ("multiline", 'title = "標題"\r\nout = join(\r\n    "🎧",\r\n    title\r\n)', ast.Call, None, 0),
    ("normalized", 'logs = ("☕", Key, Key)', ast.Name, "Key", 0),
    ("cluster", 'x = ("👩🏾\u200d💻", α, β)', ast.Name, "β", 0),
]


def positions(source, line, column):
    lines = source.split("\n")
    runs = lines[line - 1].encode()[:column].decode()
    prefix = "\n".join([*lines[:line - 1], runs])
    return {
        "raw": len(prefix.encode()),
        "lf": len(prefix.replace("\r\n", "\n").encode()),
        "utf-8": len(runs.encode()),
        "utf-16": len(runs.encode("utf-16-le")) // 2,
        "utf-32": len(runs),
    }


def make_case(name, text, kind, identifier, index):
    nodes = sorted((n for n in ast.walk(ast.parse(text))
                    if isinstance(n, kind) and getattr(n, "id", None) == identifier),
                   key=lambda n: (n.lineno, n.col_offset))
    if not 0 <= index < len(nodes):
        sys.exit(f"Requested occurrence {index + 1} among {len(nodes)} matches")
    node = nodes[index]
    attrs = {key: getattr(node, key) for key in node._attributes if key in
             {"lineno", "col_offset", "end_lineno", "end_col_offset"}}
    start = positions(text, node.lineno, node.col_offset)
    end = positions(text, node.end_lineno, node.end_col_offset)
    return {
        "id": name, "source": text, "sha256": hashlib.sha256(text.encode()).hexdigest(),
        "ast": attrs, "selection": ast.get_source_segment(text, node),
        "expected": {k: [start[k], end[k]] for k in start},
    }


if __name__ == "__main__":
    if sys.argv[1:2] == ["--name"] and len(sys.argv) in (3, 4):
        content = sys.stdin.buffer.read().decode("utf-8")
        occurrence = int(sys.argv[3]) if len(sys.argv) == 4 else 1
        case = make_case("stdin", content, ast.Name, sys.argv[2], occurrence - 1)
        print(json.dumps(case))
        sys.exit(0)
    data = [make_case(*case) for case in CASES]
    path = Path(__file__).with_name("cases.json")
    if sys.argv[1:] == ["--write"]:
        path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode())
    elif sys.argv[1:]:
        sys.exit("Usage: python3 oracle.py [--write | --name NAME [OCCURRENCE]]")
    if json.loads(path.read_bytes()) != data:
        sys.exit("Mismatch between cases.json and the Python parser")
    print(f"CPython AST + independent codec checks passed for {len(data)} specimens.")
