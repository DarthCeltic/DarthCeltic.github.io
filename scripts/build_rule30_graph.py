"""Refresh the Rule 30 import map from a pinned public Rule30PrizeKit Git tree.

The viewer supplies the previous layout. Existing positions are preserved.
Only Git objects from the public kit are read. No Lean build is performed.
Run with --source-repo PATH and optionally --check.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

PIN = "91db39579e6fde95c75096824a8a224e342aef4a"
ROOT = Path(__file__).resolve().parents[1]
VIEWER = ROOT / "rule30" / "index.html"
GRAPH = re.compile(r"^const graph=(\{.*\});$", re.M)
IMPORT = re.compile(
    r"^\s*(?:(?:public|private|meta)\s+)*import\s+(?:all\s+)?Ruliology\.([\w.]+)",
    re.M,
)


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def key(module):
    prefix = "CellularAutomata."
    return module[len(prefix):] if module.startswith(prefix) else module


def read_modules(repo):
    entries = git(repo, "ls-tree", "-r", "-z", PIN, "lean/Ruliology", "lean/Ruliology.lean")
    paths = []
    for entry in entries.split(b"\0"):
        if not entry:
            continue
        meta, raw_path = entry.split(b"\t", 1)
        path = raw_path.decode("utf-8")
        if path.endswith(".lean"):
            paths.append((path, meta.split()[2]))
    imports = {}
    root_imports = None
    with subprocess.Popen(
        ["git", "-C", str(repo), "cat-file", "--batch"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as proc:
        for path, oid in paths:
            proc.stdin.write(oid + b"\n")
            proc.stdin.flush()
            header = proc.stdout.readline().split()
            if len(header) != 3 or header[1] != b"blob":
                raise ValueError("Missing public source object")
            body = proc.stdout.read(int(header[2]))
            if proc.stdout.read(1) != b"\n":
                raise ValueError("Invalid Git object stream")
            links = {key(m) for m in IMPORT.findall(body.decode("utf-8-sig"))}
            if path == "lean/Ruliology.lean":
                root_imports = links
            else:
                module = path.removeprefix("lean/Ruliology/").removesuffix(".lean")
                imports[key(module.replace("/", "."))] = links
        proc.stdin.close()
        if proc.wait():
            raise ValueError("Git object reader failed")
    if root_imports is None:
        raise ValueError("Missing Ruliology umbrella")
    return imports, root_imports


def refresh(html, repo):
    match = GRAPH.search(html)
    if not match:
        raise ValueError("Viewer has no graph")
    nodes = json.loads(match[1])["nodes"]
    imports, umbrella = read_modules(repo)
    names = [node[0] for node in nodes]
    if len(names) != len(set(names)) or set(names) - imports.keys():
        raise ValueError("The existing layout does not match the public source")
    index = {name: i for i, name in enumerate(names)}
    for name in sorted(imports.keys() - index.keys()):
        anchors = sorted(n for n in imports[name] if n in index)
        anchor = nodes[index[anchors[0]]] if anchors else nodes[0]
        digest = hashlib.sha256(name.encode()).digest()
        dx = (digest[0] - 127) or 1
        dy = (digest[1] - 127) or 1
        scale = max(abs(dx), abs(dy))
        x = max(1, min(9999, anchor[2] + round(140 * dx / scale)))
        y = max(1, min(9999, anchor[3] + round(140 * dy / scale)))
        index[name] = len(nodes)
        nodes.append([name, anchor[1], x, y, 0, []])
    for node in nodes:
        name = node[0]
        node[4] = int(name in umbrella)
        node[5] = sorted(index[n] for n in imports[name] if n in index)
    graph = json.dumps({"sha": PIN, "nodes": nodes}, ensure_ascii=False, separators=(",", ":"))
    return html[:match.start()] + "const graph=" + graph + ";" + html[match.end():]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-repo", required=True, type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    original = VIEWER.read_text(encoding="utf-8")
    updated = refresh(original, args.source_repo)
    if args.check:
        if original != updated:
            raise SystemExit("Rule 30 graph differs from the pinned public source")
    else:
        VIEWER.write_text(updated, encoding="utf-8")
    graph = json.loads(GRAPH.search(updated)[1])
    print(f"{len(graph['nodes'])} files, {sum(len(n[5]) for n in graph['nodes'])} imports, {PIN}")


if __name__ == "__main__":
    main()
