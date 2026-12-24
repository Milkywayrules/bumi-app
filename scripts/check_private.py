#!/usr/bin/env python3
"""Finds email addresses and common key formats before strangers do.

Usage: check_private.py [BASE]
       check_private.py --text TEXT
       check_private.py --self-test
Reads all files. With BASE it also reads every line and message that the branch
added, because a later delete does not hide them. It never prints the match,
because CI logs are public too. CI also runs gitleaks, which knows more formats.
"""
import os, re, subprocess, sys

def git(*args):
    return subprocess.run(["git", *args], check=True, capture_output=True).stdout

allowed = re.compile(r"@([\w-]+\.)*(example\.(com|org|net)|example|test|invalid|localhost|internal|users\.noreply\.github\.com)$|^(noreply@(anthropic|github)\.com|git@[\w.-]+)$|@\dx\.\w+$|@v?\d+\.\d+\.|\.(png|jpe?g|webp|avif|gif|svg|ico)$", re.I)
address = re.compile(r"\w[\w.+-]*@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b", re.I)
secret = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY|\b(gh[pousr]_\w{30,}|github_pat_\w{30,}|sk-(?=[\w-]*\d)[\w-]{24,}|[sr]k_live_\w{16,}|re_(?=\w*\d)[A-Za-z0-9]{8,}_?[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|\d{8,10}:AA[\w-]{30,})")
errors = []

def scan(where, text):
    if any(not allowed.search(found) for found in address.findall(text)):
        errors.append(f"{where} has an email address. Use one at example.com")
    if secret.search(text):
        errors.append(f"{where} looks like a secret. Remove it, and replace the secret itself")


def check(base):
    for name in git("ls-files", "-z", "--cached", "--others", "--exclude-standard").decode().split("\0"):
        if name and os.path.isfile(name):
            data = open(name, "rb").read()
            scan("the name of a file", name)
            wide = data[:2] in (b"\xff\xfe", b"\xfe\xff")
            if wide or b"\0" not in data[:8000]:
                for number, line in enumerate(data.decode("utf-16" if wide else "utf-8", "replace").splitlines(), 1):
                    scan(f"{name}:{number}", line)

    for commit in git("rev-list", f"{base}..HEAD").decode().split() if base else []:
        scan(f"the message of commit {commit[:9]}", git("log", "-1", "--format=%B", commit).decode("utf-8", "replace"))
        for line in git("show", "--text", "--format=", "--unified=0", commit).decode("utf-8", "replace").splitlines():
            # Lines of binary files are skipped, because random bytes can look like a key.
            if line.startswith("+") and not line.startswith("+++") and "\0" not in line and "\ufffd" not in line:
                before = len(errors)
                scan(f"commit {commit[:9]}", line[1:])
                if len(errors) > before:
                    break


def self_test():
    # Keys are put together here, so that this file does not contain one.
    digits = "a1" * 20
    bad = ["mail budi" + "@gmail.com", "ghp_" + digits, "sk-" + digits, "sk_live_" + digits, "AKIA" + "A1" * 8,
           "-----BEGIN RSA " + "PRIVATE KEY-----", "12345678:AA" + digits]
    good = ["@AGENTS.md", "budi@example.com", "a@users.noreply.github.com", "logo@2x.png", "git@gitlab.com:a/b",
            "re_send_reminder_v2_notification", "icon@2x.pdf", "react@19.0.0-rc.abc", "postgres://bumi:bumi@db.internal:5432", "sk-loading-placeholder-row-long", "app@0.3.0", "actions/checkout@3d3c42e"]
    for text in bad + good:
        errors.clear()
        scan("test", text)
        if bool(errors) != (text in bad):
            print(f"FAIL: check_private.py: wrong answer for a self-test case that starts with {text[:6]}", file=sys.stderr)
            return 1
    return 0


if sys.argv[1:] == ["--self-test"]:
    sys.exit(self_test())
if sys.argv[1:2] == ["--text"]:
    scan("the text", sys.argv[2])
else:
    check(sys.argv[1] if len(sys.argv) > 1 else "")
for error in dict.fromkeys(errors):
    print(f"FAIL: {error}", file=sys.stderr)
sys.exit(bool(errors))
