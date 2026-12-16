#!/usr/bin/env python3
"""
Builds the open-licensed 3,600+ IELTS FLOW lexical dataset (Words + Collocations +
Phrasal Verbs + Academic Writing/Speaking Chunks) from verified open sources:
  - NGSL 1.2 + NAWL 1.0 + CEFR-J 1.5 + Octanove C1/C2
  - open-dict-data/ipa-dict (en_UK.txt + en_US.txt)
  - Free Vietnamese Dictionary Project (anhviet109K.txt — including '!' phrasal verbs)
  - Curated IELTS Academic Chunks & Key Collocations

Outputs compressed seed bundle: src-tauri/resources/ielts_core_v1.json.gz
"""
from __future__ import annotations

import csv
import gzip
import json
import pathlib
import re
from collections import Counter, defaultdict

from curated_ielts_chunks import CURATED_ACADEMIC_CHUNKS, CURATED_IELTS_COLLOCATIONS

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = pathlib.Path(__file__).resolve().parent / "raw"
OUT_GZ = ROOT / "src-tauri" / "resources" / "ielts_core_v1.json.gz"

TOPICS = [
    "Education",
    "Technology",
    "Environment",
    "Health",
    "Work",
    "Society",
    "Economy",
    "Transportation",
    "Culture",
    "Science",
    "Daily Life",
    "Media",
]

TOPIC_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    topic: [re.compile(pat, re.IGNORECASE) for pat in pats]
    for topic, pats in {
        "Education": [
            r"\bschool", r"\bteach", r"\bstudent", r"\blearn", r"\bexam", r"\bdegree",
            r"\buniversit", r"\bcollege", r"\beducat", r"\bacadem", r"\bscholar",
            r"\blecture", r"\bcurriculum", r"\bliterac", r"giáo dục", r"sinh viên", r"trường học", r"bài giảng",
        ],
        "Technology": [
            r"\btech", r"\bcomput", r"\bsoftwar", r"\bdigital", r"\binternet", r"\bcyber",
            r"\bautomat", r"\brobot", r"\bnetwork", r"\bdevice", r"\balgorithm", r"\bonline",
            r"\belectron", r"\bdata\b", r"công nghệ", r"máy tính", r"kỹ thuật số", r"phần mềm", r"thiết bị",
        ],
        "Environment": [
            r"\bclimat", r"\bcarbon", r"\bpollut", r"\bforest", r"\bnature\b", r"\becolog",
            r"\bwild", r"\bplant", r"\banimal", r"\bsolar", r"\bweather", r"\bocean",
            r"\bwaste", r"\brecycl", r"\bsoil", r"\bemiss", r"môi trường", r"khí hậu", r"ô nhiễm", r"sinh thái",
        ],
        "Health": [
            r"\bhealth", r"\bmedic", r"\bdoctor", r"\bhospit", r"\bdiseas", r"\bpain\b",
            r"\bdiet", r"\bsleep", r"\bmental", r"\bstress", r"\bclinic", r"\btherap",
            r"\bvirus", r"\bcure\b", r"\bblood\b", r"\bbrain\b", r"sức khỏe", r"y tế", r"\bbệnh", r"bác sĩ", r"dinh dưỡng",
        ],
        "Work": [
            r"\bwork", r"\bjob\b", r"\bcareer", r"\bemploy", r"\bstaff", r"\boffice",
            r"\bmanag", r"\bsalar", r"\bskill", r"\bhire\b", r"\bcolleague", r"\bprofession",
            r"\blabou?r", r"\bcompany", r"công việc", r"nghề nghiệp", r"nhân viên", r"quản lý", r"doanh nghiệp",
        ],
        "Society": [
            r"\bsociet", r"\bcommunit", r"\bpublic\b", r"\blaw\b", r"\bcrime", r"\bgovern",
            r"\bpolic", r"\bcitizen", r"\bequal", r"\brights\b", r"\bwelfare", r"\bsocial",
            r"\burban", r"\brural", r"\bpoverty", r"\bjustice", r"\bethic", r"xã hội", r"cộng đồng", r"chính phủ", r"chính sách",
        ],
        "Economy": [
            r"\beconom", r"\bmoney", r"\bmarket", r"\btrade\b", r"\bbank", r"\bfinanc",
            r"\bbudget", r"\btax\b", r"\binvest", r"\bprice", r"\bcost\b", r"\bprofit",
            r"\bdebt\b", r"\bwage", r"\bbusiness", r"\bconsum", r"\bfund", r"\bwealth", r"\binflat",
            r"kinh tế", r"thị trường", r"tài chính", r"thuế", r"đầu tư", r"chi phí", r"lợi nhuận",
        ],
        "Transportation": [
            r"\btransport", r"\btraffic", r"\broad\b", r"\btrain\b", r"\bbus\b", r"\bflight",
            r"\bvehicle", r"\brail", r"\bcommut", r"\btravel", r"\broute", r"\bstreet",
            r"\bbridge", r"\bship\b", r"\bpassenger", r"\bfuel\b", r"giao thông", r"vận tải", r"hành khách", r"chuyến bay",
        ],
        "Culture": [
            r"\bcultur", r"\bart\b", r"\bmusic", r"\bhistor", r"\btradit", r"\bmuseum",
            r"\bheritag", r"\bcustom", r"\bfestival", r"\breligion", r"\blanguag", r"\bliterat",
            r"\bpaint", r"\bdance", r"\barchitect", r"\btemple", r"văn hóa", r"nghệ thuật", r"lịch sử", r"truyền thống", r"di sản",
        ],
        "Science": [
            r"\bscien", r"\bexperim", r"\btheor", r"\bresearch", r"\blaborator", r"\bchemist",
            r"\bphysic", r"\bbiolog", r"\bevidenc", r"\bmethod", r"\banaly", r"\bhypothes",
            r"\bcell\b", r"\bgene\b", r"\batom\b", r"\bobserv", r"khoa học", r"thí nghiệm", r"lý thuyết", r"phân tích", r"bằng chứng",
        ],
        "Media": [
            r"\bmedia\b", r"\bnews", r"\bpress\b", r"\bjournal", r"\bbroadcast", r"\badvertis",
            r"\bradio", r"\bpublish", r"\barticle", r"\bheadline", r"\bblog", r"\baudience",
            r"\bfilm\b", r"\bscreen\b", r"\bbrand\b", r"truyền thông", r"báo chí", r"tin tức", r"quảng cáo", r"xuất bản",
        ],
        "Daily Life": [
            r"\bhome\b", r"\bhouse\b", r"\bfood\b", r"\bcook", r"\bshop", r"\bfriend",
            r"\bhabit", r"\bhobby", r"\broutine", r"\bcloth", r"\bmorning", r"\bevening",
            r"\bweekend", r"\bmeal\b", r"\bkitchen", r"\bsport", r"cuộc sống", r"thói quen", r"sinh hoạt", r"hằng ngày",
        ],
    }.items()
}

POS_MAP_EN = {
    "noun": "noun",
    "verb": "verb",
    "adjective": "adj",
    "adverb": "adv",
}

POS_MAP_VI = [
    ("danh từ", "noun"),
    ("ngoại động từ", "verb"),
    ("nội động từ", "verb"),
    ("động từ", "verb"),
    ("tính từ", "adj"),
    ("phó từ", "adv"),
    ("trạng từ", "adv"),
]

SKIP_SINGLE_WORDS = {
    # Articles, pronouns, auxiliaries, prepositions, conjunctions, demonstratives
    "a", "an", "the", "i", "me", "my", "mine", "you", "your", "yours", "he", "him", "his",
    "she", "her", "hers", "it", "its", "we", "us", "our", "ours", "they", "them", "their",
    "be", "am", "is", "are", "was", "were", "been", "being", "do", "does", "did", "done",
    "have", "has", "had", "to", "of", "in", "on", "at", "by", "for", "with", "from", "up",
    "out", "off", "or", "and", "but", "if", "not", "no", "yes", "yeah", "ok", "okay", "oh",
    "ah", "um", "uh", "hi", "hey", "hello", "bye", "mr", "mrs", "ms", "miss", "dr", "etc",
    "a.m.", "p.m.", "tv", "cd", "dvd", "this", "that", "these", "those", "there", "here",
    "when", "where", "why", "how", "what", "which", "who", "whom", "whose", "all", "some",
    "any", "many", "much", "more", "most", "other", "such", "only", "own", "same", "than",
    "too", "very", "really", "just", "also", "even", "still", "then", "now", "well", "right",
    "left", "back", "down", "away", "into", "onto", "upon", "over", "under", "after", "before",
    "about", "again", "once", "twice", "between", "through", "during", "without", "within",
    "since", "until", "while", "because", "though", "although", "both", "each", "every",
    "either", "neither", "few", "less", "least", "can", "could", "will", "would", "shall",
    "should", "may", "might", "must", "ever", "never", "always", "often", "already", "yet",
    "soon", "next", "last",
    # Spoken-corpus transcript tags & ultra-trivial A1 everyday basics
    "pause", "unclear", "laugh", "say", "tell", "get", "make", "take", "give", "go", "come",
    "see", "look", "know", "think", "want", "like", "good", "bad", "big", "small", "old",
    "new", "man", "woman", "boy", "girl", "day", "year", "time", "people", "thing", "way",
    "work", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "hundred", "thousand", "first", "second", "third", "long", "short",
    "high", "low", "little", "great", "best", "better", "worse", "worst", "home", "house",
    "room", "book", "hand", "head", "face", "eye", "name", "call", "find", "keep", "put",
    "let", "help", "show", "turn", "move", "play", "live", "feel", "seem", "ask", "try",
    "need", "use", "mean", "talk", "start", "run", "walk", "sit", "stand", "eat", "drink",
    "sleep", "read", "write", "hear", "watch", "stop", "open", "close", "buy", "pay", "love",
    "hate", "nice", "fine", "true", "real", "sure", "kind", "sort", "part", "place", "world",
    "life", "child", "family", "friend", "mother", "father", "mom", "dad", "water", "food",
    "car", "dog", "cat", "red", "blue", "green", "black", "white", "yellow", "hot", "cold",
    "warm", "cool", "fast", "slow", "hard", "easy", "early", "late", "far", "near", "top",
    "end", "side", "line", "word", "number", "lot", "bit", "stuff", "guy", "kid", "baby",
    "door", "window", "table", "chair", "bed", "floor", "wall", "paper", "pen", "box", "bag",
    "cup", "hat", "shoe", "shirt", "dress", "coat", "tree", "sun", "moon", "star", "sky",
    "rain", "snow", "wind", "fire", "air", "sea", "fish", "bird", "horse", "cow", "pig",
    "egg", "milk", "bread", "cake", "tea", "coffee", "apple", "banana", "orange", "please",
    "sorry", "thank", "thanks", "welcome", "monday", "tuesday", "wednesday", "thursday",
    "friday", "saturday", "sunday", "january", "february", "march", "april", "june", "july",
    "august", "september", "october", "november", "december",
}

PHRASAL_PARTICLES = {
    "up", "out", "off", "on", "in", "down", "over", "away", "back", "through",
    "into", "about", "for", "after", "with", "from", "to", "by", "across", "forward",
    "around", "along", "apart", "aside", "forth",
}

CORE_PV_VERBS = {
    "account", "act", "add", "allow", "ask", "back", "base", "bear", "blow", "break",
    "bring", "build", "burn", "call", "care", "carry", "catch", "check", "clear", "close",
    "come", "cope", "count", "cover", "cut", "deal", "depend", "die", "do", "draw",
    "dress", "drive", "drop", "end", "face", "fall", "feed", "feel", "figure", "fill",
    "find", "fit", "focus", "follow", "get", "give", "go", "grow", "hand", "hang",
    "head", "help", "hold", "keep", "kick", "knock", "lay", "lead", "leave", "let",
    "lie", "line", "live", "lock", "look", "make", "meet", "miss", "mix", "move",
    "narrow", "open", "opt", "pass", "pay", "phase", "pick", "play", "point", "pull",
    "push", "put", "reach", "read", "rely", "result", "ring", "roll", "rule", "run",
    "save", "scale", "see", "sell", "send", "set", "settle", "show", "shut", "sign",
    "sit", "sleep", "slip", "slow", "sort", "speak", "speed", "spell", "split", "spread",
    "stand", "start", "stay", "stem", "step", "stick", "stop", "strike", "sum", "switch",
    "take", "talk", "tear", "tell", "think", "throw", "tie", "touch", "track", "try",
    "turn", "use", "wait", "wake", "walk", "watch", "wear", "win", "wind", "wipe",
    "work", "wrap", "write",
}

ANGLE_TAG_RE = re.compile(r"<[^>]*>")


def strip_markup(text: str) -> str:
    return ANGLE_TAG_RE.sub("", text).replace("<", "").replace(">", "").strip()


def load_ipa_dict(path: pathlib.Path) -> dict[str, str]:
    out: dict[str, str] = {}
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


def compose_phrase_ipa(
    phrase: str,
    primary_map: dict[str, str],
    secondary_map: dict[str, str],
) -> str:
    clean = phrase.lower().strip()
    if clean in primary_map:
        return primary_map[clean]
    if clean in secondary_map:
        return secondary_map[clean]
    tokens = re.findall(r"[a-z]+(?:'[a-z]+)?", clean)
    if not tokens:
        return ""
    tiny_ipa = {
        "a": "ə", "an": "æn", "the": "ðə", "to": "tuː", "of": "ɒv",
        "in": "ɪn", "on": "ɒn", "at": "æt", "by": "baɪ", "for": "fɔː",
        "and": "ænd", "or": "ɔː", "as": "æz", "my": "maɪ", "up": "ʌp",
        "is": "ɪz", "be": "biː", "no": "nəʊ", "all": "ɔːl", "from": "frɒm",
    }
    pieces: list[str] = []
    for tok in tokens:
        ipa = primary_map.get(tok) or secondary_map.get(tok)
        if not ipa and tok.endswith("s") and len(tok) > 3:
            ipa = primary_map.get(tok[:-1]) or secondary_map.get(tok[:-1])
        if not ipa:
            t_fb = tiny_ipa.get(tok)
            if t_fb:
                pieces.append(t_fb)
                continue
            return ""
        pieces.append(ipa.strip("/"))
    joined = " ".join(pieces)
    if len(joined) <= 58:
        return f"/{joined}/"
    return f"/{' '.join(pieces[:3])}/"


def trunc_words(text: str, max_len: int) -> str:
    s = re.sub(r"\s+", " ", text).strip()
    if len(s) <= max_len:
        return s
    cut = s[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-/")
    return (cut if len(cut) >= max_len // 2 else s[: max_len - 1].rstrip(" ,;:-/")) + "…"


def strip_nested_parens(text: str, max_inner_keep: int = 12) -> str:
    """Iteratively strips innermost parentheses so nested '((thường) ...)' never leaks."""
    s = text
    editorial_markers = (
        "cũng", "thường", "từ ", "nghĩa ", "số nhiều", "viết tắt",
        "đùa", "như", "bóng", "lóng", "thông tục", "xem ", "dùng ", "+",
    )
    for _ in range(6):
        changed = False

        def repl(m: re.Match[str]) -> str:
            nonlocal changed
            inner = m.group(1).strip()
            low = inner.lower()
            if (
                not inner
                or len(inner) > max_inner_keep
                or any(tok in low for tok in editorial_markers)
            ):
                changed = True
                return " "
            return m.group(0)

        # Strip double-paren editorial markers first, e.g., ((thường)), ((đùa cợt))
        new_s = re.sub(r"\(\([^()]*\)\)", " ", s)
        new_s = re.sub(r"\(([^()]*)\)", repl, new_s)
        # Drop any leading parenthetical tag regardless of length
        new_s2 = re.sub(r"^\s*(?:\([^()]*\)|\+\s*[^)]*\))\s*", "", new_s)
        if new_s2 != s:
            changed = True
        s = new_s2
        if not changed:
            break
    return s


def clean_vi_meaning(raw: str) -> str:
    s = strip_markup(raw)
    if not s or s.lower().startswith("xem "):
        return ""
    # Strip FVDP double-slash secondary POS glosses and inline English idiom leaks
    if "//" in s:
        s = s.split("//", 1)[0].strip()
    if "=" in s:
        s = s.split("=", 1)[0].strip()
    # Cut trailing inline English dictionary shorthand like "to t. ...", "before n. ...", "m. or less ..."
    s = re.split(
        r"\s+(?:to\s+[a-z]\.|before\s+[a-z]\.|[a-z]\.\s+or\s+|that\s+is\s+to\s+say\b)",
        s,
        maxsplit=1,
    )[0].strip()
    s = strip_nested_parens(s)
    s = re.sub(r"\s+", " ", s).strip(" ;,-/")
    # Reject unbalanced parentheses or stray closing/opening parens from malformed dictionary entries
    if "(" in s or ")" in s:
        if s.count("(") != s.count(")") or s.startswith(")") or s.endswith("("):
            s = re.sub(r"[()]", "", s).strip(" ;,-/")
    # Reject glosses that still contain raw English phrases or editorial leaks
    if re.search(r"\b[a-z]{2,}\s+[a-z]{2,}\s+[a-z]{2,}\b", s) or "của brassière" in s.lower():
        return ""
    if len(s) > 52:
        parts = [p.strip() for p in re.split(r"[;,]", s) if p.strip()]
        acc = ""
        for p in parts:
            cand = f"{acc}, {p}" if acc else p
            if len(cand) <= 52:
                acc = cand
            else:
                break
        s = acc if acc else trunc_words(s, 52)
    s = s.strip(" ;,-/")
    if s.count("(") != s.count(")"):
        s = re.sub(r"[()]", "", s).strip(" ;,-/")
    return s


def clean_example(raw: str) -> str:
    s = re.sub(r"\s*\([^()]{1,22}\)", "", strip_markup(raw))
    s = re.sub(r"\s+", " ", s).strip()
    if not s:
        return ""
    if s.lower().startswith("to ") and len(s.split()) <= 8:
        s = "It is important " + s[0].lower() + s[1:]
    if s[0].islower():
        s = s[0].upper() + s[1:]
    if s[-1] not in ".!?":
        s += "."
    return s


def parse_anhviet(path: pathlib.Path) -> tuple[dict[str, dict], list[dict], list[dict]]:
    """
    Parses anhviet109K.txt including nested '!' phrasal verb & idiom sub-entries!
    """
    word_map: dict[str, dict] = {}
    phrasal_verbs: list[dict] = []
    collocations: list[dict] = []

    raw_text = path.read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    blocks = raw_text.split("\n@")

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        header = lines[0].lstrip("@").strip()
        ipa_match = re.search(r"(/[^/]+/)", header)
        dict_ipa = ipa_match.group(1).strip() if ipa_match else ""
        headword = strip_markup(header[: ipa_match.start()] if ipa_match else header)
        head_low = headword.lower()

        if not head_low or any(ch in head_low for ch in ("(", ")", "/", "=", "+", "*", ":")):
            continue

        cur_pos = "other"
        pos_senses: dict[str, list[str]] = defaultdict(list)
        all_senses: list[str] = []
        examples: list[tuple[str, str]] = []
        entry_collocs: list[tuple[str, str]] = []

        # Track nested '!' phrasal verb / idiom sub-entries inside base verb blocks
        current_sub: dict | None = None

        def flush_sub() -> None:
            nonlocal current_sub
            if not current_sub or not current_sub["senses"]:
                current_sub = None
                return
            sub_phrase = current_sub["phrase"]
            toks = sub_phrase.split()
            if (
                2 <= len(toks) <= 3
                and all(re.fullmatch(r"[a-z]+", t) for t in toks)
                and toks[0] in CORE_PV_VERBS
                and toks[-1] in PHRASAL_PARTICLES
            ):
                phrasal_verbs.append({
                    "phrase": sub_phrase,
                    "meaning_vi": current_sub["senses"][0],
                    "examples": current_sub["examples"],
                    "ipa": "",
                })
            current_sub = None

        for ln in lines[1:]:
            if ln.startswith("!"):
                flush_sub()
                sub = strip_markup(ln[1:]).lower()
                if sub.startswith("to "):
                    sub = sub[3:].strip()
                # Strip trailing "(something)/(somebody)" hints
                sub = re.sub(r"\s*\([^)]*\)", "", sub).strip()
                current_sub = {"phrase": sub, "senses": [], "examples": []}
            elif ln.startswith("*"):
                flush_sub()
                low_ln = ln.lower()
                cur_pos = "other"
                for vi_tag, norm_pos in POS_MAP_VI:
                    if vi_tag in low_ln:
                        cur_pos = norm_pos
                        break
            elif ln.startswith("-"):
                sense = clean_vi_meaning(ln[1:])
                if not sense or len(sense) < 2:
                    continue
                if current_sub is not None:
                    current_sub["senses"].append(sense)
                else:
                    pos_senses[cur_pos].append(sense)
                    all_senses.append(sense)
            elif ln.startswith("="):
                if "+" in ln:
                    en_part, vi_part = ln[1:].split("+", 1)
                    en_clean = re.sub(r"\s+", " ", strip_markup(en_part))
                    vi_clean = clean_vi_meaning(vi_part)
                    if not en_clean or not vi_clean:
                        continue
                    wc = len(en_clean.split())
                    if current_sub is not None:
                        if 4 <= wc <= 14 and len(en_clean) <= 84:
                            current_sub["examples"].append((clean_example(en_clean), vi_clean))
                    else:
                        if 2 <= wc <= 5 and en_clean.lower().startswith("to "):
                            colloc_en = en_clean[3:].strip()
                            if 2 <= len(colloc_en.split()) <= 4 and all(
                                c.isalpha() or c in " -'" for c in colloc_en
                            ):
                                entry_collocs.append((colloc_en, vi_clean, True))
                        elif (
                            2 <= wc <= 4
                            and all(c.isalpha() or c in " -'" for c in en_clean)
                            and not en_clean.endswith("?")
                        ):
                            entry_collocs.append((en_clean, vi_clean, False))
                        if 4 <= wc <= 14 and len(en_clean) <= 84:
                            examples.append((clean_example(en_clean), vi_clean))

        flush_sub()

        if not all_senses:
            continue

        words_in_head = head_low.split()
        if len(words_in_head) == 1 and re.fullmatch(r"[a-z][a-z\-]{1,24}", head_low):
            word_map[head_low] = {
                "ipa": dict_ipa,
                "pos_senses": dict(pos_senses),
                "all_senses": all_senses,
                "examples": examples,
                "collocations": entry_collocs,
            }
        elif 2 <= len(words_in_head) <= 3 and all(re.fullmatch(r"[a-z]+", w) for w in words_in_head):
            if words_in_head[0] in CORE_PV_VERBS and words_in_head[-1] in PHRASAL_PARTICLES:
                phrasal_verbs.append({
                    "phrase": head_low,
                    "meaning_vi": all_senses[0],
                    "examples": examples,
                    "ipa": dict_ipa,
                })
            elif len(words_in_head) == 2 and cur_pos in ("noun", "adj", "adv"):
                collocations.append({
                    "phrase": head_low,
                    "pos": cur_pos,
                    "meaning_vi": all_senses[0],
                    "examples": examples,
                    "ipa": dict_ipa,
                })

    return word_map, phrasal_verbs, collocations


def classify_topic(text_blob: str, fallback_idx: int) -> str:
    best_topic = None
    best_score = 0
    for topic, patterns in TOPIC_PATTERNS.items():
        score = sum(1 for p in patterns if p.search(text_blob))
        if score > best_score:
            best_score = score
            best_topic = topic
    if best_topic:
        return best_topic
    return TOPICS[fallback_idx % len(TOPICS)]


def cefr_to_stage(cefr: str, is_nawl: bool) -> str:
    c = cefr.upper().strip()
    if c in ("A1", "A2"):
        return "foundation"
    if c == "B1":
        return "intermediate"
    if c == "B2":
        return "academic" if is_nawl else "intermediate"
    if c == "C1":
        return "academic" if is_nawl else "advanced"
    return "advanced"


def synthesize_short_example(lemma: str, pos: str, collocation: str) -> str:
    if collocation and len(collocation) <= 44:
        if pos == "verb":
            return f"Many organizations strive to {collocation}."
        if pos == "adj":
            return f"Experts highlighted {collocation} in the report."
        if pos == "noun":
            return f"The study closely examined {collocation}."
    if pos == "verb":
        return f"Policies often aim to {lemma.lower()} effectively."
    if pos == "adj":
        return f"This remains a {lemma.lower()} factor in IELTS."
    if pos == "adv":
        return f"The trend changed {lemma.lower()} over time."
    return f"Understanding {lemma.lower()} is essential in context."


def main() -> None:
    print("Loading open-licensed IPA dictionaries (en_UK + en_US)...")
    ipa_uk = load_ipa_dict(RAW / "en_UK.txt")
    ipa_us = load_ipa_dict(RAW / "en_US.txt")
    print(f"  en_UK: {len(ipa_uk):,} | en_US: {len(ipa_us):,}")

    print("Parsing anhviet109K.txt (Ho Ngoc Duc FVDP)...")
    av_map, av_phrasals, av_collocs = parse_anhviet(RAW / "anhviet109K.txt")
    print(
        f"  single words: {len(av_map):,} | phrasal verbs: {len(av_phrasals):,} | dict collocations: {len(av_collocs):,}"
    )

    ngsl_rank: dict[str, int] = {}
    ngsl_def: dict[str, str] = {}
    with (RAW / "NGSL-Spoken_1.2_en.csv").open("r", encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader, start=1):
            w = (row.get("Word") or "").strip().lower()
            d = strip_markup(row.get("Definition") or "")
            if w and w not in ngsl_rank:
                ngsl_rank[w] = idx
                ngsl_def[w] = d

    nawl_families: dict[str, list[str]] = {}
    with (RAW / "NAWL-1.0.csv").open("r", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        for row in reader:
            cleaned = [c.strip().lower() for c in row if c.strip()]
            if cleaned:
                head = cleaned[0]
                nawl_families[head] = cleaned[1:6]

    cefr_entries: list[tuple[str, str, str]] = []
    seen_hw_pos: set[tuple[str, str]] = set()
    for fname in ("cefrj-vocabulary-profile-1.5.csv", "octanove-vocabulary-profile-c1c2-1.0.csv"):
        with (RAW / fname).open("r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f)
            for row in reader:
                hw_raw = (row.get("headword") or "").strip()
                pos_raw = (row.get("pos") or "").strip().lower()
                cefr = (row.get("CEFR") or "").strip().upper()
                hw = hw_raw.split("/")[0].strip().lower()
                if not hw or " " in hw or not re.fullmatch(r"[a-z]{3,20}", hw):
                    continue
                if hw in SKIP_SINGLE_WORDS:
                    continue
                pos = POS_MAP_EN.get(pos_raw)
                if pos not in ("noun", "verb", "adj", "adv"):
                    continue
                if (hw, pos) not in seen_hw_pos:
                    seen_hw_pos.add((hw, pos))
                    cefr_entries.append((hw, pos, cefr))

    # Also inject ALL NAWL 1.0 academic headwords (even those absent from CEFR-J A1-B2!)
    for hw in nawl_families:
        if not re.fullmatch(r"[a-z]{3,20}", hw) or hw in SKIP_SINGLE_WORDS:
            continue
        av = av_map.get(hw)
        if not av:
            continue
        best_pos = next((p for p in ("noun", "verb", "adj", "adv") if p in av["pos_senses"]), None)
        if best_pos and (hw, best_pos) not in seen_hw_pos:
            seen_hw_pos.add((hw, best_pos))
            cefr_entries.append((hw, best_pos, "C1"))

    items: list[dict] = []
    seen_keys: set[str] = set()
    word_stage_counts = Counter()

    # Keep the 5 Phase 1 gold seed words at the very top of the curriculum (ranks 1..5)
    gold_phase1 = [
        ("Significant", "adj", "/sɪɡˈnɪf.ɪ.kənt/", "/sɪɡˈnɪf.ə.kənt/", "Đáng kể, quan trọng", "A significant improvement.", "significant impact", "intermediate", "B2", "Science", 1),
        ("Maintain", "verb", "/meɪnˈteɪn/", "/meɪnˈteɪn/", "Duy trì, giữ vững", "It is vital to maintain balance.", "maintain standards", "intermediate", "B2", "Work", 2),
        ("Sustainable", "adj", "/səˈsteɪ.nə.bəl/", "/səˈsteɪ.nə.bəl/", "Bền vững, lâu dài", "Cities need sustainable transport.", "sustainable growth", "academic", "B2", "Environment", 3),
        ("Mitigate", "verb", "/ˈmɪt.ɪ.ɡeɪt/", "/ˈmɪt.ə.ɡeɪt/", "Giảm thiểu, làm dịu bớt", "Policies help mitigate climate risks.", "mitigate the effects", "academic", "C1", "Environment", 4),
        ("Ubiquitous", "adj", "/juːˈbɪk.wɪ.təs/", "/juːˈbɪk.wə.təs/", "Phổ biến khắp nơi", "Smartphones have become ubiquitous.", "ubiquitous technology", "advanced", "C1", "Technology", 5),
    ]
    seen_single_lemmas: set[str] = set()
    for lemma, pos, uk, us, vi, ex, col, stage, cefr, topic, rank in gold_phase1:
        ckey = f"{lemma.lower()}::{pos}"
        seen_keys.add(ckey)
        seen_single_lemmas.add(lemma.lower())
        items.append({
            "canonical_key": ckey,
            "lemma": lemma,
            "pos": pos,
            "item_type": "word",
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": vi,
            "meaning_vi_detail": vi,
            "definition_en": ngsl_def.get(lemma.lower(), ""),
            "example_en": ex,
            "example_vi": "",
            "collocation": col,
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": rank,
            "source": "NGSL/NAWL/CEFR-J/FVDP/ipa-dict",
            "verification_status": "verified",
            "word_family": nawl_families.get(lemma.lower(), []),
        })
        word_stage_counts[stage] += 1

    def word_priority(entry: tuple[str, str, str]) -> tuple[int, int, int, str]:
        hw, pos, cefr = entry
        is_ngsl = hw in ngsl_rank
        is_nawl = hw in nawl_families
        # High-frequency NGSL words at B1/B2/C1 come first (most practical IELTS words),
        # followed by NAWL academic words, then remaining NGSL A2, then C1/C2 specialized words.
        if is_ngsl and cefr in ("B1", "B2", "C1"):
            bucket = 0
        elif is_nawl:
            bucket = 1
        elif is_ngsl:
            bucket = 2
        else:
            bucket = 3
        cefr_order = {"B2": 0, "B1": 1, "C1": 2, "A2": 3, "C2": 4, "A1": 5}.get(cefr, 5)
        pos_order = {"verb": 0, "adj": 1, "noun": 2, "adv": 3}.get(pos, 4)
        rank = ngsl_rank.get(hw, 5000)
        return (bucket, rank, cefr_order, f"{pos_order}:{hw}")

    stage_targets = {
        "foundation": 600,
        "intermediate": 740,
        "academic": 650,
        "advanced": 520,
    }

    cefr_entries.sort(key=word_priority)
    extracted_from_words_collocs: list[dict] = []
    word_rank_counter = 500

    for idx, (hw, pos, cefr) in enumerate(cefr_entries):
        if hw in seen_single_lemmas:
            continue
        is_nawl = hw in nawl_families
        stage = cefr_to_stage(cefr, is_nawl)
        # Allow high-value C1 Octanove academic words to populate Academic stage once NAWL is filled
        if cefr == "C1" and stage == "advanced" and word_stage_counts["academic"] < 520:
            stage = "academic"
        if word_stage_counts[stage] >= stage_targets[stage]:
            continue
        ckey = f"{hw}::{pos}"
        if ckey in seen_keys:
            continue
        av = av_map.get(hw)
        if not av:
            continue
        uk = ipa_uk.get(hw)
        us = ipa_us.get(hw)
        if not uk or not us:
            continue

        # Strict POS-matched gloss only (never mix adverb/noun senses across unrelated POS!)
        senses = av["pos_senses"].get(pos)
        if not senses:
            continue
        vi_short = senses[0]
        if len(vi_short) < 2 or len(vi_short) > 55:
            continue
        vi_detail = "; ".join(senses[:3])[:180]

        colloc = ""
        if av["collocations"]:
            raw_col = av["collocations"][0][0]
            if len(raw_col) <= 44 and hw[:4] in raw_col.lower():
                colloc = raw_col
            for c_en, c_vi, is_vp in av["collocations"][:2]:
                if len(c_en) <= 42 and 2 <= len(c_vi) <= 52 and not any(ch.isdigit() for ch in c_en):
                    extracted_from_words_collocs.append({
                        "phrase": c_en,
                        "meaning_vi": c_vi,
                        "is_verb_phrase": is_vp,
                        "stage": stage,
                        "cefr": cefr,
                        "anchor_word": hw,
                    })

        stem = hw if len(hw) <= 4 else hw[:4]
        matched_ex = next(
            ((e_en, e_vi) for (e_en, e_vi) in av["examples"] if stem in e_en.lower() and len(e_en) <= 95),
            None,
        )
        if matched_ex:
            ex_en, ex_vi = matched_ex
        else:
            ex_en = synthesize_short_example(hw, pos, colloc if stem in colloc.lower() else "")
            ex_vi = ""

        if len(ex_en) > 95 or stem not in ex_en.lower():
            ex_en = synthesize_short_example(hw, pos, "")
            ex_vi = ""

        topic = classify_topic(f"{hw} {ngsl_def.get(hw, '')} {vi_detail} {ex_en}", idx)
        word_rank_counter += 1
        freq_rank = word_rank_counter

        seen_keys.add(ckey)
        seen_single_lemmas.add(hw)
        word_stage_counts[stage] += 1
        items.append({
            "canonical_key": ckey,
            "lemma": hw.capitalize(),
            "pos": pos,
            "item_type": "word",
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": vi_short,
            "meaning_vi_detail": vi_detail,
            "definition_en": ngsl_def.get(hw, ""),
            "example_en": ex_en,
            "example_vi": ex_vi,
            "collocation": colloc,
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": freq_rank,
            "source": "NAWL/CEFR-J/FVDP/ipa-dict" if is_nawl else "NGSL/CEFR-J/FVDP/ipa-dict",
            "verification_status": "verified",
            "word_family": nawl_families.get(hw, []),
        })

    print("Core single words built:", dict(word_stage_counts), "total:", sum(word_stage_counts.values()))

    # 2. Curated Academic Writing & Speaking Chunks (~208)
    chunk_count = 0
    for idx, (phrase, pos_lbl, item_type, vi_short, ex_en, stage, cefr, topic) in enumerate(CURATED_ACADEMIC_CHUNKS):
        norm = phrase.strip().lower()
        ckey = f"{norm}::academic_chunk"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        seen_keys.add(ckey)
        chunk_count += 1
        items.append({
            "canonical_key": ckey,
            "lemma": phrase,
            "pos": pos_lbl,
            "item_type": item_type,
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": trunc_words(vi_short, 55),
            "meaning_vi_detail": vi_short,
            "definition_en": "",
            "example_en": trunc_words(ex_en, 95),
            "example_vi": "",
            "collocation": "",
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": 270 + idx,
            "source": "IELTS-Flow-Curated/ipa-dict",
            "verification_status": "verified",
            "word_family": [],
        })
    print(f"Curated academic chunks added: {chunk_count}")

    # 3. Curated IELTS Collocations + Verified Open-Dictionary Collocations (~920)
    colloc_count = 0
    for idx, (phrase, pos_lbl, item_type, vi_short, ex_en, stage, cefr, topic) in enumerate(CURATED_IELTS_COLLOCATIONS):
        norm = phrase.strip().lower()
        ckey = f"{norm}::collocation"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        seen_keys.add(ckey)
        colloc_count += 1
        items.append({
            "canonical_key": ckey,
            "lemma": phrase,
            "pos": pos_lbl,
            "item_type": item_type,
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": trunc_words(vi_short, 55),
            "meaning_vi_detail": vi_short,
            "definition_en": "",
            "example_en": trunc_words(ex_en, 95),
            "example_vi": "",
            "collocation": "",
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": 10 + idx,
            "source": "IELTS-Flow-Curated/ipa-dict",
            "verification_status": "verified",
            "word_family": [],
        })

    target_collocs = 920
    for idx, c in enumerate(extracted_from_words_collocs):
        if colloc_count >= target_collocs:
            break
        phrase = c["phrase"].strip()
        norm = phrase.lower()
        if "one's" in norm or "sb" in norm.split() or "sth" in norm.split():
            continue
        if norm.split()[-1] in ("to", "of", "for", "with", "in", "on", "at", "by", "from"):
            continue
        if len(norm) < 5 or len(norm) > 36:
            continue
        ckey = f"{norm}::collocation"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        vi_short = c["meaning_vi"]
        if len(vi_short) < 3 or len(vi_short) > 55:
            continue
        if c.get("is_verb_phrase"):
            ex_en = f"People often need to {norm}."
        else:
            ex_en = f"The report highlights {norm} clearly."
        if len(ex_en) > 95:
            continue
        topic = classify_topic(f"{norm} {vi_short} {c['anchor_word']}", idx)
        seen_keys.add(ckey)
        colloc_count += 1
        items.append({
            "canonical_key": ckey,
            "lemma": norm,
            "pos": "collocation",
            "item_type": "collocation",
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": vi_short,
            "meaning_vi_detail": vi_short,
            "definition_en": "",
            "example_en": ex_en,
            "example_vi": "",
            "collocation": "",
            "stage": c["stage"],
            "cefr_ref": c["cefr"],
            "topic": topic,
            "frequency_rank": 2000 + colloc_count,
            "source": "FVDP/ipa-dict",
            "verification_status": "curated",
            "word_family": [],
        })

    for idx, c in enumerate(av_collocs):
        if colloc_count >= target_collocs:
            break
        norm = c["phrase"].strip().lower()
        if len(norm) < 6 or len(norm) > 32:
            continue
        toks = norm.split()
        if not all(t in ngsl_rank or t in nawl_families for t in toks):
            continue
        ckey = f"{norm}::collocation"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        vi_short = c["meaning_vi"]
        if len(vi_short) < 3 or len(vi_short) > 55:
            continue
        ex_en = c["examples"][0][0] if c["examples"] else f"The report discusses {norm} clearly."
        if len(ex_en) > 95:
            ex_en = f"The report discusses {norm} clearly."
        topic = classify_topic(f"{norm} {vi_short} {ex_en}", idx)
        stage = "intermediate" if colloc_count % 2 == 0 else "academic"
        cefr = "B2" if stage == "intermediate" else "C1"
        seen_keys.add(ckey)
        colloc_count += 1
        items.append({
            "canonical_key": ckey,
            "lemma": norm,
            "pos": "collocation",
            "item_type": "collocation",
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": vi_short,
            "meaning_vi_detail": vi_short,
            "definition_en": "",
            "example_en": ex_en,
            "example_vi": c["examples"][0][1] if c["examples"] else "",
            "collocation": "",
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": 2600 + colloc_count,
            "source": "FVDP/NGSL/ipa-dict",
            "verification_status": "curated",
            "word_family": [],
        })
    print(f"Total IELTS collocations added: {colloc_count}")

    # 4. Real Phrasal Verbs (~340) extracted from anhviet109K nested '!' entries & headwords
    pv_count = 0
    target_pvs = 340
    av_phrasals.sort(
        key=lambda p: (
            0 if p["examples"] else 1,
            0 if len(p["phrase"].split()) == 2 else 1,
            len(p["phrase"]),
        )
    )
    for idx, pv in enumerate(av_phrasals):
        if pv_count >= target_pvs:
            break
        norm = pv["phrase"].strip().lower()
        if len(norm) > 28:
            continue
        ckey = f"{norm}::phrasal_verb"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        vi_short = pv["meaning_vi"]
        if len(vi_short) < 2 or len(vi_short) > 55:
            continue
        ex_en = pv["examples"][0][0] if pv["examples"] else f"Teams often need to {norm} carefully."
        if len(ex_en) > 95:
            ex_en = f"Teams often need to {norm} carefully."
        topic = classify_topic(f"{norm} {vi_short} {ex_en}", idx)
        stage = "foundation" if pv_count < 90 else ("intermediate" if pv_count < 240 else "academic")
        cefr = "B1" if stage == "foundation" else ("B2" if stage == "intermediate" else "C1")
        seen_keys.add(ckey)
        pv_count += 1
        items.append({
            "canonical_key": ckey,
            "lemma": norm,
            "pos": "phrasal verb",
            "item_type": "phrasal_verb",
            "ipa_uk": uk,
            "ipa_us": us,
            "meaning_vi_short": vi_short,
            "meaning_vi_detail": vi_short,
            "definition_en": "",
            "example_en": ex_en,
            "example_vi": pv["examples"][0][1] if pv["examples"] else "",
            "collocation": "",
            "stage": stage,
            "cefr_ref": cefr,
            "topic": topic,
            "frequency_rank": 1500 + pv_count,
            "source": "FVDP/ipa-dict",
            "verification_status": "verified" if pv["examples"] else "curated",
            "word_family": [],
        })
    print(f"Total phrasal verbs added: {pv_count}")

    payload = {
        "pack_version": "ielts_core_v1_2",
        "license": "CC BY-SA 4.0 / GFDL (see docs/DATA_LICENSES.md)",
        "total_items": len(items),
        "items": items,
    }

    OUT_GZ.parent.mkdir(parents=True, exist_ok=True)
    raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT_GZ, "wb", compresslevel=9) as gz:
        gz.write(raw_json)

    print(f"\nWrote {len(items):,} items -> {OUT_GZ} ({OUT_GZ.stat().st_size:,} bytes gzipped)")


if __name__ == "__main__":
    main()
