"""Falha se o repositório tiver GUIDs ou IPs que possam ser IDs reais.

GUIDs permitidos: papéis internos do Azure (iguais em todo tenant) e o GUID zero.
IPs permitidos: faixas de documentação (RFC 5737), loopback e 0.0.0.0.
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "build", "node_modules", ".terraform"}
TEXT_SUFFIXES = {
    ".bicep", ".bicepparam", ".json", ".md", ".yml", ".yaml", ".py", ".sh",
    ".txt", ".tf", ".tfvars", ".hcl", ".example",
}

ALLOWED_GUIDS = {
    "00000000-0000-0000-0000-000000000000",
    "4633458b-17de-408a-b874-0445c86b69e6",  # Key Vault Secrets User
    "8e3af657-a8ff-443c-a75c-2fe8c4bcb635",  # Owner
    "b24988ac-6180-42a0-ab88-20f7382dd24c",  # Contributor
    "00482a5a-887f-4fb3-b363-3b7fe8e74483",  # Key Vault Administrator
}
GUID = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
ALLOWED_IP_PREFIXES = ("192.0.2.", "198.51.100.", "203.0.113.", "127.", "0.0.0.0")


def files():
    for path in ROOT.rglob("*"):
        if path.is_file() and not SKIP_DIRS & set(path.relative_to(ROOT).parts):
            if path.suffix in TEXT_SUFFIXES or path.name.startswith(".env"):
                yield path


def main():
    problems = []
    for path in files():
        text = path.read_text(encoding="utf-8", errors="ignore")
        for match in GUID.finditer(text):
            if match.group(0).lower() not in ALLOWED_GUIDS:
                problems.append(f"{path.relative_to(ROOT)}: GUID {match.group(0)}")
        for match in IPV4.finditer(text):
            ip = match.group(0)
            if not ip.startswith(ALLOWED_IP_PREFIXES):
                problems.append(f"{path.relative_to(ROOT)}: IP {ip}")
    for problem in problems:
        print(problem)
    print(f"{len(problems)} achado(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
