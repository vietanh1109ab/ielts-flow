#!/usr/bin/env python3
"""
Deterministic Quality & License Audit Gate for IELTS FLOW Lexical Dataset.
Fails with non-zero exit code if ANY item violates quality invariants.
"""
from __future__ import annotations

import gzip
import json
import pathlib
import re
import sys
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATASET_GZ = ROOT / "src-tauri" / "resources" / "ielts_core_v1.json.gz"

VALID_STAGES = {"foundation", "intermediate", "academic", "advanced"}
VALID_TOPICS = {
    "Education", "Technology", "Environment", "Health", "Work", "Society",
    "Economy", "Transportation", "Culture", "Science", "Daily Life", "Media",
}
VALID_ITEM_TYPES = {"word", "collocation", "phrasal_verb", "academic_chunk"}
HTML_RE = re.compile(r"<[^>]+>")
BANNED_STOPWORDS = {
    "that", "this", "these", "those", "there", "here", "when", "where", "why", "how",
    "yeah", "very", "just", "then", "now", "all", "about", "more", "pause", "unclear",
}
UNSAFE_CONTENT_RE = re.compile(
    r"\b("
    r"slut|whore|bitch|bastard|fuck|fucker|fucking|shit|shitty|crap|asshole|dick|cock|pussy|cunt|"
    r"sex|sexual|sexually|sexy|rape|raped|raping|rapist|masturbate|masturbates|masturbation|"
    r"penis|vagina|vulva|clitoris|nipple|nipples|orgasm|ejaculate|sperm|semen|erotic|fetish|"
    r"nude|naked|undress|undressed|intercourse|condom|incest|molest|pedophile|crotch|groin|"
    r"anus|rectum|genital|genitals|scrotum|testicle|solar plexus|hook up|make love|"
    r"torture|tortured|torturing|terrorist|terrorists|murder|murderer|suicide|stab|stabbed|"
    r"massacre|slaughter|decapitate|robber|kidnap|hostage|strangle|heroin|cocaine|overdose|"
    r"firedrake|supervillain|vampire|zombie|slob"
    r")\b",
    re.IGNORECASE,
)
ROBOTIC_EX_RE = re.compile(
    r"(^It is important to |Effective policies aim to|Careful timing is needed|The idea of .+ comes up|This pattern reflects a notably|Global patterns have shifted|The report highlights|The report discusses|Teams often need to|People often need to|important element of a good life in pigs)",
    re.IGNORECASE,
)


def main() -> int:
    if not DATASET_GZ.exists():
        print(f"ERROR: Dataset not found at {DATASET_GZ}")
        return 1

    with gzip.open(DATASET_GZ, "rb") as f:
        data = json.load(f)

    items = data.get("items", [])
    errors: list[str] = []
    seen_keys: set[str] = set()
    seen_word_lemmas: set[str] = set()

    by_stage = Counter()
    by_topic = Counter()
    by_type = Counter()

    if len(items) < 3600:
        errors.append(f"Total items {len(items)} < required 3600")

    for i, item in enumerate(items):
        ckey = item.get("canonical_key", "")
        lemma = item.get("lemma", "").strip()
        pos = item.get("pos", "").strip()
        itype = item.get("item_type", "")
        ipa_uk = item.get("ipa_uk", "").strip()
        ipa_us = item.get("ipa_us", "").strip()
        vi = item.get("meaning_vi_short", "").strip()
        ex = item.get("example_en", "").strip()
        stage = item.get("stage", "")
        topic = item.get("topic", "")

        if not ckey or ckey in seen_keys:
            errors.append(f"Row {i}: missing or duplicate canonical_key={ckey!r}")
        seen_keys.add(ckey)

        if itype == "word":
            low_lemma = lemma.lower()
            if low_lemma in BANNED_STOPWORDS:
                errors.append(f"Row {i}: banned function stopword as IELTS word: {lemma!r}")
            if low_lemma in seen_word_lemmas:
                errors.append(f"Row {i}: duplicate single-word lemma across POS: {lemma!r}")
            seen_word_lemmas.add(low_lemma)
            stem = low_lemma if len(low_lemma) <= 4 else low_lemma[:4]
            if stem not in ex.lower():
                errors.append(f"Row {i}: example_en missing word stem {stem!r} for {lemma!r}: {ex!r}")
        if "//" in vi or "to t." in vi.lower() or "before n." in vi.lower() or vi.startswith("+"):
            errors.append(f"Row {i}: raw dictionary markup leaked in meaning_vi_short: {vi!r}")
        if vi.count("(") != vi.count(")") or "((" in vi or "(cũng)" in vi.lower() or "( & )" in vi:
            errors.append(f"Row {i}: malformed or nested parenthesis leaked in meaning_vi_short: {vi!r}")

        if not lemma or len(lemma) > 64:
            errors.append(f"Row {i}: invalid lemma={lemma!r}")
        if not pos:
            errors.append(f"Row {i}: empty pos for {lemma!r}")
        if itype not in VALID_ITEM_TYPES:
            errors.append(f"Row {i}: invalid item_type={itype!r}")
        if stage not in VALID_STAGES:
            errors.append(f"Row {i}: invalid stage={stage!r}")
        if topic not in VALID_TOPICS:
            errors.append(f"Row {i}: invalid topic={topic!r}")
        if not (ipa_uk.startswith("/") and ipa_uk.endswith("/") and len(ipa_uk) >= 3) or ipa_uk in ("/ˈfreɪz/", "/ˌkɒl.əˈkeɪ.ʃən/"):
            errors.append(f"Row {i}: invalid or placeholder ipa_uk={ipa_uk!r} for {lemma!r}")
        if not (ipa_us.startswith("/") and ipa_us.endswith("/") and len(ipa_us) >= 3) or ipa_us in ("/ˈfreɪz/", "/ˌkɒl.əˈkeɪ.ʃən/"):
            errors.append(f"Row {i}: invalid or placeholder ipa_us={ipa_us!r} for {lemma!r}")
        if "people often a " in ex.lower() or "people often an " in ex.lower():
            errors.append(f"Row {i}: ungrammatical example for {lemma!r}: {ex!r}")
        if not vi or len(vi) > 60:
            errors.append(f"Row {i}: invalid meaning_vi_short length ({len(vi)}) for {lemma!r}: {vi!r}")
        if not ex or len(ex) > 105:
            errors.append(f"Row {i}: invalid example_en length ({len(ex)}) for {lemma!r}: {ex!r}")
        if HTML_RE.search(vi) or HTML_RE.search(ex) or HTML_RE.search(lemma):
            errors.append(f"Row {i}: HTML markup leaked in {lemma!r}")
        if UNSAFE_CONTENT_RE.search(lemma) or UNSAFE_CONTENT_RE.search(ex):
            errors.append(f"Row {i}: NSFW/unsafe workplace content in {lemma!r}: {ex!r}")
        if ROBOTIC_EX_RE.search(ex):
            errors.append(f"Row {i}: robotic template example in {lemma!r}: {ex!r}")
        if any(bad_ch in ipa_uk for bad_ch in ("'", ":", "ɛ", "ɐ", "ɹ", "ɫ")) or "ˈeɪ " in ipa_uk:
            errors.append(f"Row {i}: non-Oxford IPA symbol in {lemma!r}: {ipa_uk!r}")

        by_stage[stage] += 1
        by_topic[topic] += 1
        by_type[itype] += 1

    # Ensure every stage, every topic, and every item_type has substantive coverage
    for s in VALID_STAGES:
        if by_stage[s] < 400:
            errors.append(f"Stage {s!r} under-populated: {by_stage[s]} (< 400)")
    for t in VALID_TOPICS:
        if by_topic[t] < 80:
            errors.append(f"Topic {t!r} under-populated: {by_topic[t]} (< 80)")
    if by_type["word"] < 2100:
        errors.append(f"Core words under-populated: {by_type['word']} (< 2100)")
    if by_type["collocation"] < 800:
        errors.append(f"Collocations under-populated: {by_type['collocation']} (< 800)")
    if by_type["phrasal_verb"] < 250:
        errors.append(f"Phrasal verbs under-populated: {by_type['phrasal_verb']} (< 250)")
    if by_type["academic_chunk"] < 150:
        errors.append(f"Academic chunks under-populated: {by_type['academic_chunk']} (< 150)")

    print("=== IELTS FLOW Dataset Validation Report ===")
    print(f"Total validated lexical items : {len(items):,}")
    print(f"Compressed size               : {DATASET_GZ.stat().st_size:,} bytes")
    print(f"By Item Type                  : {dict(by_type)}")
    print(f"By Stage                      : {dict(by_stage)}")
    print(f"By Topic                      : {dict(by_topic)}")

    if errors:
        print(f"\nFAILED with {len(errors)} validation errors (showing first 15):")
        for e in errors[:15]:
            print("  -", e)
        return 1

    print("\nPASS: All quality, IPA, length, deduplication, and coverage checks succeeded!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
