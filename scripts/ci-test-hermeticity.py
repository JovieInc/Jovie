import ast
import json
import re
import sys


def name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return f"{name(node.value)}.{node.attr}"
    return ""


def text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else ""


tree = ast.parse(sys.stdin.read())
aliases = {}
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        aliases.update({alias.asname or alias.name: alias.name for alias in node.names})
    if isinstance(node, ast.ImportFrom) and node.module in ("os", "subprocess"):
        aliases.update({alias.asname or alias.name: f"{node.module}.{alias.name}" for alias in node.names})


def qualified(node):
    root, dot, rest = name(node).partition(".")
    return aliases.get(root, root) + dot + rest


findings = []
for node in ast.walk(tree):
    if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Load) and qualified(node.value) == "os.environ":
        key = text(node.slice)
        if key.startswith("GITHUB_"):
            findings.append({"identity": f"env:{key}", "line": node.lineno})
    if not isinstance(node, ast.Call) or not node.args:
        continue
    command = qualified(node.func)
    first = node.args[0]
    if command in ("os.getenv", "os.environ.get", "os.environ.setdefault", "os.environ.pop"):
        key = text(first)
        if key.startswith("GITHUB_"):
            findings.append({"identity": f"env:{key}", "line": node.lineno})
    if command in ("subprocess.run", "subprocess.Popen", "subprocess.call", "subprocess.check_call", "subprocess.check_output", "os.system", "os.popen"):
        candidate = text(first.elts[0]) if isinstance(first, (ast.List, ast.Tuple)) and first.elts else text(first)
        if re.search(r"(?:^|[;&|]\s*|\$\(\s*)(?:[\w/.-]+/)?gh(?=$|\s)", candidate.strip()):
            findings.append({"identity": f"gh:{command}", "line": node.lineno})

print(json.dumps(findings))
