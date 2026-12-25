#!/usr/bin/env python3
"""Point out phrases that make a text sound generated or translated.

Usage: check_text.py FILE...   or   echo "text" | check_text.py
       check_text.py --self-test
Exits with 1 when something is found. A clean result is not proof of good text.
"""
import re
import sys

PATTERNS = {
    "long dash": r"[—]",
    "stock English phrase": r"\b(?:seamless(?:ly)?|game[- ]changer|unlock|delve|leverage|elevate|in today's|here's the thing|let that sink in|at its core)\b",
    "not X, it's Y": r"\b(?:it's|this is) not (?:just |only )?[^.\n]{1,40}[,.] it's\b",
    "tidak hanya, tetapi juga": r"\b(?:tidak|nggak|bukan) (?:hanya|cuma|sekadar)\b[^.\n]{1,60}\b(?:tetapi|tapi|melainkan)\b",
    "office Indonesian": r"\b(?:dalam rangka|di era digital|adapun|guna meningkatkan|dapat dengan mudah)\b",
    "English idiom in Indonesian": r"\b(?:kata terakhir|di penghujung hari|level berikutnya|akar masalahnya)\b",
    "translated tech word": r"\b(?:galat|peramban|tangkapan layar|jalur bahagia)\b",
}
FORMAL = r"\bAnda\b"
CASUAL = r"\b(?:nggak|gak|udah|banget|kok|sih|nge-\w+)\b"


def check(text):
    text = text.replace("’", "'")
    found = []
    for number, line in enumerate(text.splitlines(), 1):
        for name, pattern in PATTERNS.items():
            for match in re.finditer(pattern, line, re.IGNORECASE):
                found.append((number, name, match.group(0)))
        if re.search(FORMAL, line) and re.search(CASUAL, line, re.IGNORECASE):
            found.append((number, "mixed register", "Anda with casual words"))
    return found


def self_test():
    bad = [
        "It’s not a tool, it's a movement.",
        "Tidak hanya cepat, tetapi juga mudah.",
        "Anda nggak perlu daftar.",
        "Kata terakhir di tangan manusia.",
        "Ada galat di halaman bayar.",
        "A seamless way — really.",
    ]
    good = [
        "Token listrik tinggal dikit, isi hari ini ya.",
        "Pajak motor jatuh tempo 12 Januari.",
        "The water bill is due on Friday.",
        "Pembayaran berhasil. Anda bisa menutup halaman ini.",
    ]
    failed = [t for t in bad if not check(t)] + [t for t in good if check(t)]
    for text in failed:
        print(f"self-test failed: {text}")
    print("self-test: " + ("failed" if failed else "passed"))
    return 1 if failed else 0


def main(args):
    if args == ["--self-test"]:
        return self_test()
    sources = [(path, open(path, encoding="utf-8").read()) for path in args]
    if not sources:
        sources = [("stdin", sys.stdin.read())]
    total = 0
    for name, text in sources:
        for line, kind, words in check(text):
            print(f"{name}:{line}: {kind}: {words}")
            total += 1
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
