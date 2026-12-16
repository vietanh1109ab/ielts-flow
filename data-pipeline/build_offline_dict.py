#!/usr/bin/env python3
"""
Compiles a fast, clean ~45,000-entry Offline English-Vietnamese Reference Dictionary
for IELTS Flow's system-wide Quick Dictionary (Alt+Shift+D) from already-fetched
open-licensed sources:
  - Free Vietnamese Dictionary Project (data-pipeline/raw/anhviet109K.txt)
  - open-dict-data/ipa-dict (data-pipeline/raw/en_UK.txt, data-pipeline/raw/en_US.txt)

Output: src-tauri/resources/dict_ref_v1.json.gz (compact array-of-tuples format)
"""
from __future__ import annotations

import gzip
import json
import pathlib
import re
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = pathlib.Path(__file__).resolve().parent / "raw"
OUT_GZ = ROOT / "src-tauri" / "resources" / "dict_ref_v1.json.gz"

ANGLE_TAG_RE = re.compile(r"<[^>]*>")
VALID_HEADWORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z' -]{0,44}$")

POS_MAP_VI = [
    ("danh từ", "noun"),
    ("ngoại động từ", "verb"),
    ("nội động từ", "verb"),
    ("động từ", "verb"),
    ("tính từ", "adj"),
    ("phó từ", "adv"),
    ("trạng từ", "adv"),
    ("giới từ", "prep"),
    ("liên từ", "conj"),
    ("đại từ", "pron"),
    ("thán từ", "interj"),
]


def strip_markup(text: str) -> str:
    return ANGLE_TAG_RE.sub("", text).replace("<", "").replace(">", "").strip()


def load_ipa_dict(path: pathlib.Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    with path.open("r", encoding="utf-8", errors="replace") as f:
        for line in f:
            parts = line.rstrip("\r\n").split("\t")
            if len(parts) >= 2:
                word = parts[0].strip().lower()
                ipa_first = parts[1].split(",")[0].strip()
                if word and ipa_first and word not in out:
                    if not ipa_first.startswith("/"):
                        ipa_first = f"/{ipa_first}/"
                    out[word] = ipa_first
    return out


def clean_sense(raw: str, max_len: int = 110) -> str:
    s = strip_markup(raw)
    if not s or s.lower().startswith("xem "):
        return ""
    if "//" in s:
        s = s.split("//", 1)[0].strip()
    if "=" in s:
        s = s.split("=", 1)[0].strip()
    s = re.sub(r"\(\([^()]*\)\)", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" ;,-/")
    if len(s) > max_len:
        cut = s[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-/")
        s = (cut if len(cut) >= max_len // 2 else s[: max_len - 1]) + "…"
    return s


def main() -> None:
    anhviet = RAW / "anhviet109K.txt"
    if not anhviet.exists():
        raise FileNotFoundError(f"Missing {anhviet}")

    ipa_uk = load_ipa_dict(RAW / "en_UK.txt")
    ipa_us = load_ipa_dict(RAW / "en_US.txt")

    raw_text = anhviet.read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    blocks = raw_text.split("\n@")

    entries: dict[str, dict] = {}
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        header = lines[0].lstrip("@").strip()
        ipa_match = re.search(r"(/[^/]+/)", header)
        dict_ipa = ipa_match.group(1).strip() if ipa_match else ""
        headword = strip_markup(header[: ipa_match.start()] if ipa_match else header)
        if not headword or not VALID_HEADWORD_RE.fullmatch(headword):
            continue
        tokens = headword.split()
        if len(tokens) > 3:
            continue

        head_low = headword.lower()
        cur_pos = "other"
        senses: list[str] = []
        examples: list[str] = []
        colloc = ""

        for ln in lines[1:]:
            if ln.startswith("*"):
                low = ln[1:].strip().lower()
                for vi_k, en_p in POS_MAP_VI:
                    if vi_k in low:
                        cur_pos = en_p
                        break
            elif ln.startswith("-"):
                c = clean_sense(ln[1:].strip(), max_len=105)
                if c and c not in senses and len(senses) < 4:
                    senses.append(c)
            elif ln.startswith("="):
                ex_part = ln[1:].split("+", 1)[0].strip()
                ex_clean = strip_markup(ex_part)
                if ex_clean and 12 <= len(ex_clean) <= 130 and len(examples) < 1:
                    if ex_clean[0].islower():
                        ex_clean = ex_clean[0].upper() + ex_clean[1:]
                    if ex_clean[-1] not in ".!?":
                        ex_clean += "."
                    examples.append(ex_clean)
            elif ln.startswith("!") and not colloc:
                cand = strip_markup(ln[1:]).strip()
                if 4 <= len(cand) <= 45 and not any(ch in cand for ch in "(=/"):
                    colloc = cand

        if not senses:
            continue

        uk = ipa_uk.get(head_low) or dict_ipa or ipa_us.get(head_low) or ""
        us = ipa_us.get(head_low) or uk
        has_ipa = 1 if (head_low in ipa_uk or head_low in ipa_us or dict_ipa) else 0
        has_ex = 1 if examples else 0
        is_single = 1 if len(tokens) == 1 else 0
        score = (is_single * 4) + (has_ipa * 3) + (has_ex * 2) + min(len(senses), 3)

        prev = entries.get(head_low)
        if prev is None or score > prev["score"]:
            meaning_short = senses[0]
            if len(meaning_short) > 68:
                meaning_short = clean_sense(meaning_short, 68)
            meaning_detail = "; ".join(senses[:3])
            entries[head_low] = {
                "score": score,
                "row": [
                    headword,
                    cur_pos,
                    uk[:48],
                    us[:48],
                    meaning_short,
                    meaning_detail,
                    examples[0] if examples else "",
                    colloc,
                ],
            }

    # Rank highest-utility entries first, cap at 45,000 for crisp <2 MB gzipped size & <5ms lookup
    ranked = sorted(entries.values(), key=lambda x: (-x["score"], x["row"][0].lower()))
    selected = [item["row"] for item in ranked[:45_000]]
    selected.sort(key=lambda r: r[0].lower())

    OUT_GZ.parent.mkdir(parents=True, exist_ok=True)
    payload = {"version": "dict_ref_v1", "count": len(selected), "entries": selected}
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT_GZ, "wb", compresslevel=9) as f:
        f.write(raw_bytes)

    gz_size = OUT_GZ.stat().st_size
    print(f"Built {OUT_GZ} with {len(selected):,} entries ({gz_size:,} bytes gzipped)")


if __name__ == "__main__":
    main()
