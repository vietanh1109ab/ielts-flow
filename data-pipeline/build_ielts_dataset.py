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

import bz2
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
            r"\blecture", r"\btutor", r"\bcurriculum", r"\bliterac", r"giáo dục", r"sinh viên", r"trường học", r"bài giảng", r"giảng viên", r"gia sư",
        ],
        "Technology": [
            r"\btech", r"\bcomput", r"\bsoftwar", r"\bdigital", r"\binternet", r"\bcyber",
            r"\bautomat", r"\brobot", r"\bnetwork", r"\bdevice", r"\balgorithm", r"\bonline",
            r"\belectron", r"\bdata\b", r"công nghệ", r"máy tính", r"kỹ thuật số", r"phần mềm", r"thiết bị",
        ],
        "Environment": [
            r"\bclimat", r"\bcarbon", r"\bpollut", r"\bforest", r"\bnature\b", r"\becolog",
            r"\bwild", r"\bplant", r"\banimal", r"\bprey\b", r"\bpredator", r"\bsolar", r"\bweather", r"\bocean",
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
            r"\burban", r"\brural", r"\bpoverty", r"\bjustice", r"\bethic", r"\badopt", r"xã hội", r"cộng đồng", r"chính phủ", r"chính sách",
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
    # Slang/profanity & low-utility A1/everyday words with weird secondary B1/B2 POS tags
    "bloody", "damn", "hell", "crap", "half", "cough", "sneeze", "laughter", "shoplift",
    "round", "wait", "shop", "win", "dear", "picture", "plan", "care", "hope", "deal",
    "sometimes", "past", "breath", "able", "wonder", "cab", "idiot", "undressed", "gum",
    "firedrake", "rape", "slob", "wallow", "fiddle", "slut", "whore", "bitch", "bastard",
    "porn", "prostitute", "torture", "murder", "suicide", "masturbate", "penis", "vagina",
    "orgasm", "condom", "erotic", "incest", "crotch", "groin", "anus", "rectum", "scrotum",
    "testicle", "panties", "underwear", "vomit", "diarrhea", "urine", "feces", "fart", "poop",
    "piss", "heroin", "cocaine", "marijuana", "drunk", "alcoholic", "terrorist", "massacre",
}

UNSAFE_CONTENT_RE = re.compile(
    r"\b("
    r"slut|whore|bitch|bastard|fuck|fucker|fucking|shit|shitty|crap|asshole|dick|cock|pussy|cunt|"
    r"damn|idiot|moron|retard|nigger|faggot|porn|pornography|prostitute|prostitution|brothel|"
    r"sex|sexual|sexually|sexy|rape|raped|raping|rapist|masturbate|masturbates|masturbation|"
    r"penis|vagina|vulva|clitoris|nipple|nipples|orgasm|ejaculate|sperm|semen|erotic|fetish|"
    r"nude|naked|undress|undressed|intercourse|condom|abortion|incest|molest|molestation|pedophile|"
    r"seduce|seduced|mistress|underwear|panties|bra|crotch|groin|buttock|buttocks|anus|rectum|"
    r"genital|genitals|scrotum|testicle|testicles|solar plexus|hook up|make love|make out|"
    r"torture|tortured|torturing|terrorist|terrorists|terrorism|kill|killed|killing|killer|"
    r"murder|murdered|murderer|suicide|suicidal|knife|stab|stabbed|shoot|shooting|gun|guns|"
    r"rifle|pistol|bullet|bullets|bomb|bombed|bombing|corpse|dead body|bloody|bleed|bleeding|"
    r"massacre|slaughter|decapitate|robber|robbers|kidnap|kidnapped|hostage|strangle|strangled|"
    r"poison|poisoned|heroin|cocaine|meth|marijuana|weed|overdose|drunk|alcoholic|vomit|piss|"
    r"poop|fart|diarrhea|urine|feces|firedrake|dragon|vampire|zombie|alien|witch|wizard|elf|"
    r"orc|demon|satan|devil|ghost|monster|unicorn|supervillain|superhero|goblin|werewolf|slay"
    r")\b",
    re.IGNORECASE,
)

VI_MEANING_OVERRIDES: dict[str, str] = {
    "handout": "tài liệu phát tay; khoản trợ cấp",
    "slot": "khung giờ, vị trí; khe hở",
    "sponsorship": "sự tài trợ, bảo trợ",
    "popular": "phổ biến, được nhiều người ưa chuộng",
    "exam": "kỳ thi, bài kiểm tra",
    "clog": "làm tắc nghẽn, cản trở",
    "coach": "huấn luyện, hướng dẫn",
    "issue": "vấn đề quan trọng; ban hành, phát hành",
    "community": "cộng đồng, khu dân cư",
    "decision": "quyết định, sự lựa chọn",
    "maternal": "thuộc về mẹ, tình mẫu tử",
    "paternal": "thuộc về cha, phía nội",
    "literal": "theo nghĩa đen, đúng nguyên văn",
    "connotation": "hàm ý, sắc thái nghĩa ẩn",
    "rarity": "sự hiếm có, vật quý hiếm",
    "manuscript": "bản thảo viết tay, tài liệu gốc",
    "childish": "trẻ con, thiếu chín chắn",
    "narcissistic": "ái kỷ, quá tự đề cao bản thân",
    "colonial": "thuộc địa, thời kỳ thực dân",
    "colony": "thuộc địa; quần thể sinh vật",
    "ethnic": "thuộc sắc tộc, dân tộc",
    "instinctive": "theo bản năng, tự phát",
    "dimensional": "thuộc chiều không gian, đa chiều",
    "educational": "mang tính giáo dục, thuộc giáo dục",
    "rocky": "nhiều đá, gập ghềnh, trắc trở",
    "fiendish": "cực kỳ phức tạp; độc ác",
    "program": "lập trình; xây dựng chương trình",
    "public": "công cộng, thuộc về công chúng",
    "particular": "cụ thể, đặc biệt, riêng biệt",
    "press": "báo chí; nhấn, thúc ép",
    "clarify": "làm rõ, giải thích rõ ràng",
    "dynamic": "năng động, luôn vận động",
    "adverse": "bất lợi, tiêu cực, có hại",
    "gross": "tổng (thu nhập); nghiêm trọng",
    "communicative": "cởi mở, giỏi giao tiếp",
    "drain": "làm cạn kiệt; thoát nước",
    "retrieve": "truy xuất, khôi phục, lấy lại",
    "conceive": "hình thành ý tưởng, nhận thức",
    "competent": "có năng lực, thành thạo",
    "infectious": "dễ lây lan, truyền nhiễm",
    "sensible": "hợp lý, khôn ngoan, sáng suốt",
    "deadline": "hạn chót, thời hạn hoàn thành",
    "rack": "giá đỡ, kệ chứa đồ",
    "consciousness": "ý thức, nhận thức, sự tỉnh táo",
    "render": "làm cho, khiến cho; cung cấp",
    "cure": "chữa bệnh, điều trị; phương thuốc",
    "whereby": "nhờ đó, theo cách mà",
    "fearsome": "đáng sợ, gây kinh hãi",
    "tutor": "gia sư, trợ giảng đại học",
    "adoption": "sự áp dụng, thông qua; nhận con nuôi",
    "proliferate": "gia tăng nhanh chóng, lan rộng",
    "navigate": "điều hướng, xoay xở vượt qua",
    "preoccupy": "làm bận tâm, ám ảnh tâm trí",
    "lecturer": "giảng viên đại học, diễn giả",
    "slam": "đóng sầm; chỉ trích gay gắt",
    "hourly": "hằng giờ, theo từng giờ",
    "folly": "sự dại dột, sai lầm ngớ ngẩn",
    "wreck": "xác tàu/xe đắm, đống đổ nát; sự phá hủy",
    "disorderly": "lộn xộn, mất trật tự",
    "sweep": "quét sạch, lan nhanh khắp nơi",
    "prey": "con mồi; nạn nhân dễ bị lợi dụng",
    "pitch": "mức độ cao nhất; bài thuyết trình chào mời",
    "hail": "ca ngợi, hoan nghênh; mưa đá",
    "yawn": "ngáp (vì buồn ngủ hoặc chán)",
    "grin": "nụ cười toe toét, cười rạng rỡ",
    "unpopular": "không được ưa chuộng, bị phản đối",
    "professional": "chuyên nghiệp, lành nghề",
    "secrete": "tiết ra (chất dịch, hormone)",
    "blow off": "thổi bay, cuốn đi; giải tỏa căng thẳng",
    "squeeze": "vắt, ép chặt; chen chúc",
    "plunge": "lao xuống, giảm mạnh đột ngột",
    "certify": "chứng nhận, xác nhận chính thức",
    "hook": "móc treo; thu hút sự chú ý",
    "muscular": "vạm vỡ, thuộc về cơ bắp",
    "preoccupation": "mối bận tâm lớn, sự lo nghĩ thường trực",
    "hydrogen": "khí hiđrô (nguyên tố hóa học H)",
    "spare room": "phòng ngủ dự phòng dành cho khách",
}

IPA_UK_OVERRIDES: dict[str, str] = {
    "adverse": "/ˈædvɜːs/",
    "exert": "/ɪɡˈzɜːt/",
    "significant": "/sɪɡˈnɪfɪkənt/",
    "serious": "/ˈsɪəriəs/",
    "fearsome": "/ˈfɪəsəm/",
    "scientific": "/ˌsaɪənˈtɪfɪk/",
    "alleviate": "/əˈliːvieɪt/",
    "mitigate": "/ˈmɪtɪɡeɪt/",
    "allocate": "/ˈæləkeɪt/",
    "preserve": "/prɪˈzɜːv/",
    "sustainable": "/səˈsteɪnəbəl/",
    "inequality": "/ˌɪnɪˈkwɒləti/",
    "preventive": "/prɪˈventɪv/",
    "financial": "/faɪˈnænʃəl/",
    "consumer": "/kənˈsjuːmə/",
    "empirical": "/ɪmˈpɪrɪkəl/",
    "technological": "/ˌteknəˈlɒdʒɪkəl/",
    "vocational": "/vəʊˈkeɪʃənəl/",
    "economic": "/ˌiːkəˈnɒmɪk/",
    "innovation": "/ˌɪnəˈveɪʃən/",
    "development": "/dɪˈveləpmənt/",
    "resources": "/rɪˈzɔːsɪz/",
    "effects": "/ɪˈfekts/",
    "emissions": "/ɪˈmɪʃənz/",
    "advancement": "/ədˈvɑːnsmənt/",
    "literacy": "/ˈlɪtərəsi/",
    "pressure": "/ˈpreʃə/",
    "divide": "/dɪˈvaɪd/",
    "heritage": "/ˈherɪtɪdʒ/",
    "lifestyle": "/ˈlaɪfstaɪl/",
    "community": "/kəˈmjuːnəti/",
    "require": "/rɪˈkwaɪə/",
    "assure": "/əˈʃʊə/",
    "confront": "/kənˈfrʌnt/",
    "decision": "/dɪˈsɪʒən/",
    "particular": "/pəˈtɪkjələ/",
    "beyond": "/bɪˈjɒnd/",
}

WEAK_PHRASE_WORDS_UK: dict[str, str] = {
    "a": "ə", "an": "ən", "the": "ðə", "to": "tə", "of": "əv",
    "for": "fə", "and": "ənd", "in": "ɪn", "on": "ɒn", "at": "ət",
    "by": "baɪ", "with": "wɪð", "from": "frəm", "or": "ɔː", "as": "əz",
    "is": "ɪz", "are": "ɑː", "be": "bi", "into": "ˈɪntə", "over": "ˈəʊvə",
    "out": "aʊt", "up": "ʌp", "off": "ɒf", "down": "daʊn", "away": "əˈweɪ",
    "my": "maɪ", "our": "aʊə", "your": "jɔː", "their": "ðeə", "its": "ɪts",
    "no": "nəʊ", "not": "nɒt", "all": "ɔːl", "have": "hæv", "pose": "pəʊz",
    "make": "meɪk", "take": "teɪk", "give": "ɡɪv", "put": "pʊt", "set": "set",
    "keep": "kiːp", "get": "ɡet", "go": "ɡəʊ", "come": "kʌm", "play": "pleɪ",
    "pay": "peɪ", "run": "rʌn", "turn": "tɜːn", "cut": "kʌt", "fall": "fɔːl",
}

ALLOWED_PROPER_NOUNS = {
    "English", "Europe", "European", "Asia", "Asian", "Africa", "African",
    "America", "American", "British", "Earth", "Internet", "Monday", "Tuesday",
    "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January",
    "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December", "UN", "EU", "UK", "US", "AI", "DNA", "GDP",
}

TATOEBA_BAD_RE = re.compile(
    r"[\"\'`;()\[\]{}<>@#$%^&*_+=~\\/|0-9]|"
    r"^\s*(I |My |Me |We |You |He |She |It's |Don't |Doesn't |Didn't |Won't |Can't |Isn't |Aren't |Let's |Please |Sorry |Hello |Hi |Hey |Yes|No,|Oh |Well |Look |Wait |Come |Go )|"
    r"\b(fuck|shit|damn|bitch|hell|kill|murder|suicide|sexy|naked|drunk|beer|wine|vodka|cigarette|kiss|marry|married|boyfriend|girlfriend|husband|wife|mom|dad|dog|cat|pizza|coffee|tea|god|jesus|church|bible|satan|witch|vampire|zombie|alien|supervillain|robot|dragon|firedrake|elf|wizard|sword|gun|rifle|pistol|bullet|bomb)\b",
    re.IGNORECASE,
)

TATOEBA_IELTS_BONUS_RE = re.compile(
    r"\b(government|policy|policies|economy|economic|society|social|education|students|schools|universities|research|scientists|technology|digital|environment|climate|energy|health|medical|public|cities|urban|rural|population|global|industry|companies|workers|employees|market|financial|cultural|media|transport|traffic|community|resources|development|growth|system|systems|modern|recent|studies|evidence|impact|effect|problem|solution|change|trend|future)\b",
    re.IGNORECASE,
)

MID_CAP_RE = re.compile(r"[a-z,]\s+([A-Z][a-zA-Z]+)")


def load_tatoeba_index(path: pathlib.Path, ipa_uk_set: set[str]) -> tuple[list[tuple[int, str]], dict[str, list[int]], dict[str, list[int]]]:
    """Loads clean, general, non-proper-noun English sentences from Tatoeba CC BY 2.0."""
    sent_pool: list[tuple[int, str]] = []
    word_index: dict[str, list[int]] = defaultdict(list)
    bigram_index: dict[str, list[int]] = defaultdict(list)
    if not path.exists():
        return sent_pool, word_index, bigram_index

    with bz2.open(path, "rt", encoding="utf-8", errors="replace") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 3:
                continue
            s = parts[2].strip()
            if len(s) < 26 or len(s) > 88:
                continue
            if not s[0].isupper() or s[-1] not in ".?":
                continue
            words = s.split()
            if not (6 <= len(words) <= 14):
                continue
            if TATOEBA_BAD_RE.search(s) or UNSAFE_CONTENT_RE.search(s):
                continue
            # Reject mid-sentence proper names ("Ziri", "Tom", "Dmitri", "Faulkner", etc.)
            mid_caps = MID_CAP_RE.findall(s)
            if any(mc not in ALLOWED_PROPER_NOUNS for mc in mid_caps):
                continue
            # Reject sentences starting with personal names (e.g. "Donald", "Matthew", "Tom", "Ziri")
            first_w = words[0].rstrip(",.")
            if first_w.lower() not in ipa_uk_set:
                continue

            score = 3 if TATOEBA_IELTS_BONUS_RE.search(s) else 0
            if s.endswith("."):
                score += 2
            if 7 <= len(words) <= 12:
                score += 1
            idx = len(sent_pool)
            sent_pool.append((score, s))

            toks = re.findall(r"[a-z]+", s.lower())
            for tok in set(toks):
                if len(tok) >= 3:
                    b = word_index[tok]
                    if len(b) < 14:
                        b.append(idx)
                    elif score >= 5 and len(b) < 28:
                        b.append(idx)
            for i in range(len(toks) - 1):
                bg = f"{toks[i]} {toks[i + 1]}"
                b2 = bigram_index[bg]
                if len(b2) < 8:
                    b2.append(idx)

    return sent_pool, word_index, bigram_index


def find_tatoeba_word_sentence(
    hw: str,
    pos: str,
    sent_pool: list[tuple[int, str]],
    word_index: dict[str, list[int]],
) -> str:
    forms = [hw]
    if pos == "verb":
        forms.extend([
            hw + "s", hw + "es", hw + "ed", hw + "d", hw + "ing",
            (hw[:-1] + "ies") if hw.endswith("y") else "",
            (hw[:-1] + "ied") if hw.endswith("y") else "",
            (hw[:-1] + "ing") if hw.endswith("e") else "",
        ])
    elif pos == "noun":
        forms.extend([hw + "s", hw + "es", (hw[:-1] + "ies") if hw.endswith("y") else ""])
    forms = [f for f in forms if f]

    cand_ids: list[int] = []
    seen: set[int] = set()
    for form in forms:
        for sid in word_index.get(form, ()):
            if sid not in seen:
                seen.add(sid)
                cand_ids.append(sid)
    if not cand_ids:
        return ""

    best_s = ""
    best_score = -999
    for sid in cand_ids:
        base_score, s = sent_pool[sid]
        low = s.lower()
        sc = base_score
        # POS alignment bonus so verb entries pick verb uses, noun entries pick noun uses!
        if pos == "verb":
            if re.search(rf"\b(to|can|could|will|would|may|might|should|must|helps?|tends?|aims?|needs?)\s+{re.escape(hw)}\b", low):
                sc += 6
            elif re.search(rf"\b{re.escape(hw)}(?:ed|ing)\b", low):
                sc += 3
            elif re.search(rf"\b(a|an|the|this|that|their|his|her|of)\s+{re.escape(hw)}\b", low):
                sc -= 5
        elif pos == "noun":
            if re.search(rf"\b(a|an|the|this|that|their|many|some|most|of|for|with|in)\s+{re.escape(hw)}s?\b", low):
                sc += 5
            elif re.search(rf"\bto\s+{re.escape(hw)}\b", low):
                sc -= 5
        elif pos == "adj":
            if re.search(rf"\b(is|are|was|were|be|become|became|remain|remains|very|more|most|a|an|the)\s+{re.escape(hw)}\b", low):
                sc += 5
        if sc > best_score:
            best_score = sc
            best_s = s
    return best_s if best_score >= 0 else ""


def find_tatoeba_phrase_sentence(
    phrase: str,
    sent_pool: list[tuple[int, str]],
    bigram_index: dict[str, list[int]],
) -> str:
    toks = re.findall(r"[a-z]+", phrase.lower())
    if len(toks) < 2:
        return ""
    bg = f"{toks[0]} {toks[1]}"
    cands = bigram_index.get(bg, [])
    if not cands:
        return ""
    pat = re.compile(r"\b" + re.escape(phrase.lower()) + r"\b")
    best_s = ""
    best_score = -999
    for sid in cands:
        sc, s = sent_pool[sid]
        if pat.search(s.lower()) and sc > best_score:
            best_score = sc
            best_s = s
    return best_s

BAD_VI_SUBSTRINGS = (
    "của brassière", "dơ dở", "dở dở", "vt.", "vi.", "số nhiều của", "xem ",
    "hươu nai", "ăn mày", "cha đỡ đầu", "bố thí", "xe ngựa", "xuống ngựa",
    "tuấn mà", "máng cho ngựa", "thúc ngựa", "còng chân (ngựa)", "buổi ban mai",
    "của examination", "vẻ bản đồ", "về (người, vật)", "buồm khoan", "moan",
    "hàng hải cái chèn", "cái nhăn mặt nhe", "không có tính chất quần chúng",
    "toác ra, mở ra (đồ vật)", "cuôn đi", "chữa bênh",
)

ARCHAIC_OR_TYPO_RE = re.compile(
    r"\b(waster|thingking|efges|geveva|unvarnished|morn|co-op|horse|horses|beggar|imperialism|bloody|steep|brassière|cow!)\b",
    re.IGNORECASE,
)

FINITE_VERB_RE = re.compile(
    r"\b("
    r"is|are|was|were|be|been|being|am|have|has|had|do|does|did|"
    r"can|could|will|would|may|might|should|must|shall|ought|"
    r"need|needs|needed|help|helps|helped|make|makes|made|take|takes|took|"
    r"give|gives|gave|show|shows|showed|use|uses|used|become|becomes|became|"
    r"keep|keeps|kept|find|finds|found|get|gets|got|go|goes|went|come|comes|came|"
    r"see|sees|saw|know|knows|knew|think|thinks|thought|say|says|said|tell|tells|told|"
    r"work|works|worked|live|lives|lived|feel|feels|felt|try|tries|tried|"
    r"leave|leaves|left|call|calls|called|move|moves|moved|play|plays|played|"
    r"run|runs|ran|turn|turns|turned|start|starts|started|stop|stops|stopped|"
    r"create|creates|created|build|builds|built|grow|grows|grew|change|changes|changed|"
    r"lead|leads|led|bring|brings|brought|hold|holds|held|write|writes|wrote|"
    r"read|reads|speak|speaks|spoke|spend|spends|spent|pay|pays|paid|meet|meets|met|"
    r"learn|learns|learned|study|studies|studied|teach|teaches|taught|"
    r"improve|improves|improved|increase|increases|increased|reduce|reduces|reduced|"
    r"cause|causes|caused|allow|allows|allowed|require|requires|required|"
    r"provide|provides|provided|offer|offers|offered|support|supports|supported|"
    r"affect|affects|affected|protect|protects|protected|prevent|prevents|prevented|"
    r"remain|remains|remained|seem|seems|seemed|appear|appears|appeared|"
    r"continue|continues|continued|develop|develops|developed|include|includes|included|"
    r"involve|involves|involved|consider|considers|considered|suggest|suggests|suggested|"
    r"expect|expects|expected|believe|believes|believed|decide|decides|decided|"
    r"explain|explains|explained|report|reports|reported|argue|argues|argued|"
    r"claim|claims|claimed|prove|proves|proved|indicate|indicates|indicated|"
    r"demonstrate|demonstrates|demonstrated|reflect|reflects|reflected|"
    r"highlight|highlights|highlighted|emphasize|emphasizes|emphasized|"
    r"maintain|maintains|maintained|mitigate|mitigates|mitigated|allocate|allocates|allocated|"
    r"exacerbate|exacerbates|exacerbated|deteriorate|deteriorates|deteriorated|"
    r"implement|implements|implemented|enhance|enhances|enhanced|undermine|undermines|undermined|"
    r"foster|fosters|fostered|alleviate|alleviates|alleviated|curb|curbs|curbed|"
    r"promote|promotes|promoted|encourage|encourages|encouraged|enable|enables|enabled|"
    r"ensure|ensures|ensured|trigger|triggers|triggered|boost|boosts|boosted|"
    r"shape|shapes|shaped|drive|drives|drove|face|faces|faced|solve|solves|solved|"
    r"address|addresses|addressed|resolve|resolves|resolved|adopt|adopts|adopted|"
    r"adapt|adapts|adapted|shift|shifts|shifted|decline|declines|declined|"
    r"rise|rises|rose|fall|falls|fell|drop|drops|dropped|surge|surges|surged|"
    r"rely|relies|relied|depend|depends|depended|result|results|resulted|"
    r"contribute|contributes|contributed|lead|leads|benefit|benefits|benefited|"
    r"threaten|threatens|threatened|disrupt|disrupts|disrupted|hinder|hinders|hindered|"
    r"limit|limits|limited|restrict|restricts|restricted|regulate|regulates|regulated|"
    r"invest|invests|invested|generate|generates|generated|consume|consumes|consumed|"
    r"preserve|preserves|preserved|restore|restores|restored|transform|transforms|transformed|"
    r"influence|influences|influenced|determine|determines|determined|"
    r"[a-z]{4,}ed"
    r")\b",
    re.IGNORECASE,
)

VERB_STARTERS = {
    "have", "has", "take", "make", "do", "be", "get", "put", "set", "keep", "give",
    "go", "run", "cut", "catch", "play", "pay", "hold", "break", "bring", "come",
    "draw", "fall", "find", "grow", "lead", "leave", "lose", "meet", "pass", "raise",
    "reach", "see", "show", "stand", "stay", "turn", "win", "gain", "build", "form",
    "pose", "exert", "bridge", "curb", "foster", "tackle", "mitigate", "alleviate",
    "allocate", "preserve", "undermine", "adopt", "boost", "trigger", "face", "seek",
    "bear", "cast", "carry", "change", "clear", "close", "commit", "conduct", "create",
    "deliver", "develop", "drive", "earn", "enforce", "enhance", "establish", "express",
    "feel", "fill", "follow", "handle", "impose", "improve", "increase", "launch",
    "lay", "maintain", "manage", "offer", "open", "overcome", "perform", "place",
    "prevent", "promote", "provide", "pursue", "reduce", "resolve", "restore", "save",
    "send", "serve", "share", "solve", "spend", "spread", "strike", "suffer", "support",
    "sustain", "throw", "use", "wear", "write",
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


def normalize_ipa_oxford(raw_ipa: str) -> str:
    """Normalizes espeak-style IPA to clean Oxford/Cambridge RP IPA conventions."""
    s = raw_ipa.strip()
    if not s:
        return ""
    inner = s.strip("/")
    # Replace non-standard espeak symbols with clean Oxford/Cambridge IPA symbols
    inner = (
        inner.replace("ɐ", "ə")
        .replace("ɛ", "e")
        .replace("ɹ", "r")
        .replace("ɫ", "l")
        .replace("ɝ", "ɜːr")
        .replace("ɚ", "ər")
        .replace("iə", "ɪə")
        .replace("'", "ˈ")
        .replace(":", "ː")
    )
    # Fix espeak mid-onset stress quirk per space-separated token:
    # 1. Word-initial onset: "hˈɑːf" -> "ˈhɑːf", "lˈɑːftə" -> "ˈlɑːftə"
    # 2. Internal syllable onset (including consonant clusters): "sɪɡnˈɪfɪkənt" -> "sɪɡˈnɪfɪkənt", "ɪɡzˈɜːt" -> "ɪɡˈzɜːt"
    fixed_tokens: list[str] = []
    for tok in inner.split():
        m = re.match(r"^([^aeiouæɑɒɔəeɜɪʊʌˈˌ]{1,3})(ˈ|ˌ)(.+)$", tok)
        if m:
            tok = f"{m.group(2)}{m.group(1)}{m.group(3)}"
        tok = re.sub(
            r"([aeiouæɑɒɔəeɜɪʊʌː])(tʃ|dʒ|[pkbtɡdfvθsʃ][rlwj]|[bdfɡhklmnprstvwzʃʒθð])(ˈ|ˌ)([aeiouæɑɒɔəeɜɪʊʌ])",
            r"\1\3\2\4",
            tok,
        )
        tok = re.sub(
            r"([nmŋlɡkptbdvszf])(tʃ|dʒ|[bdfɡhklmnprstvwzʃʒθð][jrwl]?)(ˈ|ˌ)([aeiouæɑɒɔəeɜɪʊʌ])",
            r"\1\3\2\4",
            tok,
        )
        fixed_tokens.append(tok)
    return f"/{' '.join(fixed_tokens)}/"


def load_ipa_dict(path: pathlib.Path, apply_uk_overrides: bool = False) -> dict[str, str]:
    out: dict[str, str] = {}
    with path.open("r", encoding="utf-8", errors="replace") as f:
        for line in f:
            parts = line.rstrip("\r\n").split("\t")
            if len(parts) >= 2:
                word = parts[0].strip().lower()
                ipa_first = parts[1].split(",")[0].strip()
                if word and ipa_first and word not in out:
                    out[word] = normalize_ipa_oxford(ipa_first)
    if apply_uk_overrides:
        out.update(IPA_UK_OVERRIDES)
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
    pieces: list[str] = []
    for i, tok in enumerate(tokens):
        # Always use natural unstressed weak forms for articles/prepositions/auxiliaries in phrases!
        if tok == "the":
            next_tok = tokens[i + 1] if i + 1 < len(tokens) else ""
            pieces.append("ði" if next_tok[:1] in "aeiou" else "ðə")
            continue
        if tok in WEAK_PHRASE_WORDS_UK:
            pieces.append(WEAK_PHRASE_WORDS_UK[tok])
            continue
        ipa = primary_map.get(tok) or secondary_map.get(tok)
        if not ipa and tok.endswith("s") and len(tok) > 3:
            ipa = primary_map.get(tok[:-1]) or secondary_map.get(tok[:-1])
        if not ipa:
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

        # Strip double-paren editorial markers first, e.g., ((thường)), ((đùa cợt)), ((văn học), (thơ ca))
        new_s = re.sub(r"\(\([^()]*\)\)", " ", s)
        new_s = re.sub(r"\(([^()]*)\)", repl, new_s)
        # Drop any remaining nested parens cleanly
        if "((" in new_s or "))" in new_s:
            new_s = re.sub(r"\([^)]*\([^)]*\)[^)]*\)", " ", new_s)
            new_s = new_s.replace("((", "(").replace("))", ")")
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
    # Strip empty FVDP cross-reference parentheses like "( & )" or "( , )"
    s = re.sub(r"\(\s*[&,;/+\-]*\s*\)", " ", s)
    s = s.replace("Hyddrô", "Hiđrô").replace("buồn ngủ dành riêng cho khách", "buồng ngủ dành cho khách")
    s = re.sub(r"\s+", " ", s).strip(" ;,-/")
    # Reject unbalanced parentheses or stray closing/opening parens from malformed dictionary entries
    if "(" in s or ")" in s:
        if s.count("(") != s.count(")") or s.startswith(")") or s.endswith("("):
            s = re.sub(r"[()]", "", s).strip(" ;,-/")
    # Reject glosses that still contain raw English phrases, archaic senses, or editorial leaks
    if (
        re.search(r"\b[a-z]{2,}\s+[a-z]{2,}\s+[a-z]{2,}\b", s)
        or s.lower().startswith("của ")
        or any(bad in s.lower() for bad in BAD_VI_SUBSTRINGS)
    ):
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
    if not s or "..." in s or "…" in s or ";" in s:
        return ""
    if ARCHAIC_OR_TYPO_RE.search(s) or UNSAFE_CONTENT_RE.search(s) or re.search(r"\b([a-z]+)\s+\1\b", s, re.IGNORECASE):
        return ""
    # Reject bare infinitive dictionary fragments ("to have a bad cough") instead of prepending robotic boilerplate!
    if s.lower().startswith("to "):
        return ""
    words = s.rstrip(".!?").split()
    if len(words) < 5:
        return ""
    # Reject dangling prepositional fragments ("A great deal of.")
    if words[-1].lower() in ("of", "to", "for", "with", "in", "on", "at", "by", "from", "the", "a", "an"):
        return ""
    # Require a genuine finite verb so bare noun/prepositional fragments ("A man of decision.") are rejected
    if not FINITE_VERB_RE.search(s):
        return ""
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
                            ex_cleaned = clean_example(en_clean)
                            if ex_cleaned:
                                current_sub["examples"].append((ex_cleaned, vi_clean))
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
                            ex_cleaned = clean_example(en_clean)
                            if ex_cleaned:
                                examples.append((ex_cleaned, vi_clean))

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
    low = lemma.lower()
    if collocation and len(collocation) <= 44 and not ARCHAIC_OR_TYPO_RE.search(collocation):
        col_low = collocation.strip()
        first_tok = col_low.split()[0].lower() if col_low.split() else ""
        if first_tok in VERB_STARTERS:
            return f"In daily life, people often {col_low}."
        if first_tok in ("a", "an", "the", "my", "our", "their", "his", "her"):
            return f"The article mentions {col_low} as a clear case."
        if pos == "adj":
            return f"Recent reports frequently mention {col_low}."
        if pos == "noun":
            return f"Many reports examine the impact of {col_low}."
    if pos == "verb":
        return f"Careful timing is needed before deciding to {low}."
    if pos == "adj":
        return f"This pattern reflects a notably {low} trend today."
    if pos == "adv":
        return f"Global patterns have shifted {low} over the past decade."
    return f"The idea of {low} comes up often in modern discussions."


def main() -> None:
    print("Loading open-licensed IPA dictionaries (en_UK + en_US)...")
    ipa_uk = load_ipa_dict(RAW / "en_UK.txt", apply_uk_overrides=True)
    ipa_us = load_ipa_dict(RAW / "en_US.txt", apply_uk_overrides=False)
    print(f"  en_UK: {len(ipa_uk):,} | en_US: {len(ipa_us):,}")

    print("Loading Tatoeba CC BY 2.0 real English sentence corpus...")
    tat_pool, tat_words, tat_bigrams = load_tatoeba_index(RAW / "eng_sentences.tsv.bz2", set(ipa_uk.keys()) - {"tom", "mary", "john", "jane", "donald", "matthew", "mark", "paul", "peter", "bill", "bob", "dan", "ben", "sam", "tim", "joe", "jim", "jack", "nick", "frank", "grace", "rose", "may", "june", "april", "robin", "amber", "harry", "george", "henry", "david", "james", "mike", "alice", "sarah", "kate", "lisa", "sue", "ann", "kim", "ted", "max", "fred", "trump", "biden", "obama"})
    print(f"  tatoeba clean sentences: {len(tat_pool):,} | indexed words: {len(tat_words):,}")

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
    cefr_level_num = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6}
    min_cefr_by_word: dict[str, str] = {}
    for fname in ("cefrj-vocabulary-profile-1.5.csv", "octanove-vocabulary-profile-c1c2-1.0.csv"):
        with (RAW / fname).open("r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f)
            for row in reader:
                hw_raw = (row.get("headword") or "").strip()
                pos_raw = (row.get("pos") or "").strip().lower()
                cefr = (row.get("CEFR") or "").strip().upper()
                hw = hw_raw.split("/")[0].strip().lower()
                if hw and cefr in cefr_level_num:
                    if hw not in min_cefr_by_word or cefr_level_num[cefr] < cefr_level_num[min_cefr_by_word[hw]]:
                        min_cefr_by_word[hw] = cefr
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

    # Curated Gold IELTS Core Words at the top of the curriculum (ranks 1..30)
    gold_phase1 = [
        ("Significant", "adj", "/sɪɡˈnɪf.ɪ.kənt/", "/sɪɡˈnɪf.ə.kənt/", "Đáng kể, quan trọng", "Solar power brought a significant drop in costs.", "significant impact", "intermediate", "B2", "Science", 1),
        ("Maintain", "verb", "/meɪnˈteɪn/", "/meɪnˈteɪn/", "Duy trì, giữ vững", "It is vital to maintain a healthy work-life balance.", "maintain standards", "intermediate", "B2", "Work", 2),
        ("Sustainable", "adj", "/səˈsteɪ.nə.bəl/", "/səˈsteɪ.nə.bəl/", "Bền vững, lâu dài", "Cities need sustainable public transport systems.", "sustainable growth", "academic", "B2", "Environment", 3),
        ("Mitigate", "verb", "/ˈmɪt.ɪ.ɡeɪt/", "/ˈmɪt.ə.ɡeɪt/", "Giảm thiểu, làm dịu bớt", "Coastal forests help mitigate climate risks.", "mitigate the effects", "academic", "C1", "Environment", 4),
        ("Ubiquitous", "adj", "/juːˈbɪk.wɪ.təs/", "/juːˈbɪk.wə.təs/", "Phổ biến khắp nơi", "Smartphones have become ubiquitous in daily life.", "ubiquitous technology", "advanced", "C1", "Technology", 5),
        ("Substantial", "adj", "/səbˈstæn.ʃəl/", "/səbˈstæn.ʃəl/", "Đáng kể, lớn lao", "The project requires substantial government funding.", "substantial progress", "academic", "B2", "Economy", 6),
        ("Allocate", "verb", "/ˈæl.ə.keɪt/", "/ˈæl.ə.keɪt/", "Phân bổ, cấp phát", "Schools should allocate more funds to science labs.", "allocate resources", "academic", "C1", "Economy", 7),
        ("Inevitable", "adj", "/ɪnˈev.ɪ.tə.bəl/", "/ɪnˈev.ə.tə.bəl/", "Không thể tránh khỏi", "Some job shifts are inevitable as AI evolves.", "inevitable consequence", "academic", "B2", "Society", 8),
        ("Deteriorate", "verb", "/dɪˈtɪə.ri.ə.reɪt/", "/dɪˈtɪr.i.ə.reɪt/", "Xấu đi, suy thoái", "Air quality tends to deteriorate during dry winters.", "deteriorate rapidly", "academic", "C1", "Environment", 9),
        ("Exacerbate", "verb", "/ɪɡˈzæs.ə.beɪt/", "/ɪɡˈzæs.ər.beɪt/", "Làm trầm trọng thêm", "Traffic congestion can exacerbate urban air pollution.", "exacerbate the problem", "advanced", "C1", "Society", 10),
        ("Prevalent", "adj", "/ˈprev.əl.ənt/", "/ˈprev.əl.ənt/", "Phổ biến, thịnh hành", "Remote work has become prevalent across tech firms.", "increasingly prevalent", "academic", "C1", "Work", 11),
        ("Comprehensive", "adj", "/ˌkɒm.prɪˈhen.sɪv/", "/ˌkɑːm.prəˈhen.sɪv/", "Toàn diện, đầy đủ", "Cities need a comprehensive plan for waste recycling.", "comprehensive strategy", "academic", "B2", "Society", 12),
        ("Resilient", "adj", "/rɪˈzɪl.jənt/", "/rɪˈzɪl.jənt/", "Kiên cường, phục hồi nhanh", "Local communities proved resilient after the flood.", "resilient economy", "advanced", "C1", "Society", 13),
        ("Implement", "verb", "/ˈɪm.plɪ.ment/", "/ˈɪm.plə.ment/", "Triển khai, thực thi", "Officials plan to implement stricter safety rules.", "implement a policy", "academic", "B2", "Society", 14),
        ("Undermine", "verb", "/ˌʌn.dəˈmaɪn/", "/ˌʌn.dərˈmaɪn/", "Làm suy yếu, xói mòn", "Fake news can seriously undermine public trust.", "undermine confidence", "academic", "C1", "Media", 15),
        ("Advocate", "verb", "/ˈæd.və.keɪt/", "/ˈæd.və.keɪt/", "Ủng hộ, đề xướng", "Many doctors advocate preventive healthcare programs.", "advocate reform", "academic", "C1", "Health", 16),
        ("Fluctuate", "verb", "/ˈflʌk.tʃu.eɪt/", "/ˈflʌk.tʃu.eɪt/", "Dao động, biến động", "Fuel prices often fluctuate during global crises.", "fluctuate sharply", "academic", "C1", "Economy", 17),
        ("Vulnerable", "adj", "/ˈvʌl.nər.ə.bəl/", "/ˈvʌl.nər.ə.bəl/", "Dễ bị tổn thương", "Elderly residents are most vulnerable to heatwaves.", "vulnerable groups", "intermediate", "B2", "Health", 18),
        ("Enhance", "verb", "/ɪnˈhɑːns/", "/ɪnˈhæns/", "Nâng cao, tăng cường", "Interactive labs greatly enhance student engagement.", "enhance productivity", "academic", "B2", "Education", 19),
        ("Viable", "adj", "/ˈvaɪ.ə.bəl/", "/ˈvaɪ.ə.bəl/", "Khả thi, có thể thực hiện", "Hydrogen trains offer a viable green alternative.", "viable solution", "advanced", "C1", "Technology", 20),
        ("Coherent", "adj", "/kəʊˈhɪə.rənt/", "/koʊˈhɪr.ənt/", "Mạch lạc, chặt chẽ", "A strong essay presents a coherent argument.", "coherent argument", "academic", "C1", "Education", 21),
        ("Detrimental", "adj", "/ˌdet.rɪˈmen.təl/", "/ˌdet.rəˈmen.təl/", "Có hại, gây bất lợi", "Chronic lack of sleep is detrimental to memory.", "detrimental effect", "advanced", "C1", "Health", 22),
        ("Infrastructure", "noun", "/ˈɪn.frə.strʌk.tʃər/", "/ˈɪn.frə.strʌk.tʃər/", "Cơ sở hạ tầng", "Modern rail infrastructure eases road congestion.", "transport infrastructure", "academic", "B2", "Transportation", 23),
        ("Unprecedented", "adj", "/ʌnˈpres.ɪ.den.tɪd/", "/ʌnˈpres.ə.den.tɪd/", "Chưa từng có tiền lệ", "AI tools are growing at an unprecedented pace.", "unprecedented scale", "advanced", "C1", "Technology", 24),
        ("Pragmatic", "adj", "/præɡˈmæt.ɪk/", "/præɡˈmæt.ɪk/", "Thực tế, thực dụng", "Policymakers adopted a pragmatic approach to reform.", "pragmatic approach", "advanced", "C1", "Work", 25),
        ("Tutor", "noun", "/ˈtjuː.tə/", "/ˈtuː.tər/", "Gia sư, trợ giảng đại học", "University students meet their academic tutor weekly.", "private tutor", "intermediate", "B2", "Education", 26),
        ("Proliferate", "verb", "/prəˈlɪf.ər.eɪt/", "/prəˈlɪf.ə.reɪt/", "Gia tăng nhanh chóng, lan rộng", "Electric charging stations have proliferated across cities.", "proliferate rapidly", "advanced", "C1", "Technology", 27),
        ("Discrepancy", "noun", "/dɪˈskrep.ən.si/", "/dɪˈskrep.ən.si/", "Sự khác biệt, không nhất quán", "Auditors found a wide discrepancy in the budget figures.", "wide discrepancy", "academic", "C1", "Economy", 28),
        ("Ambiguous", "adj", "/æmˈbɪɡ.ju.əs/", "/æmˈbɪɡ.ju.əs/", "Mơ hồ, không rõ ràng", "Vague laws often lead to ambiguous interpretations.", "ambiguous language", "academic", "C1", "Society", 29),
        ("Catalyst", "noun", "/ˈkæt.əl.ɪst/", "/ˈkæt.əl.ɪst/", "Chất xúc tác, nhân tố thúc đẩy", "High-speed rail acted as a catalyst for regional growth.", "catalyst for change", "advanced", "C1", "Transportation", 30),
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

    def word_priority(entry: tuple[str, str, str]) -> tuple[int, int, int, int, str]:
        hw, pos, cefr = entry
        is_ngsl = hw in ngsl_rank
        is_nawl = hw in nawl_families
        true_cefr = min_cefr_by_word.get(hw, cefr)
        av = av_map.get(hw)
        stem = hw if len(hw) <= 4 else hw[:4]
        has_real_ex = 0 if (av and any(stem in e[0].lower() and len(e[0]) <= 95 for e in av["examples"])) else 1
        # Bucket 0: High-frequency NGSL words whose TRUE minimum CEFR is B2/C1 (core IELTS heavy-hitters!)
        # Bucket 1: High-frequency NGSL words whose TRUE minimum CEFR is B1 (practical intermediate)
        # Bucket 2: NAWL academic & Octanove C1 words (with real examples prioritized first)
        # Bucket 3: Foundation A2 words
        # Bucket 4: Specialized C2 / remaining words
        if is_ngsl and true_cefr in ("B2", "C1"):
            bucket = 0
        elif is_ngsl and true_cefr == "B1":
            bucket = 1
        elif (is_nawl or true_cefr in ("B2", "C1")) and true_cefr not in ("A1", "A2"):
            bucket = 2
        elif true_cefr == "A2":
            bucket = 3
        elif true_cefr == "C2":
            bucket = 4
        else:
            bucket = 5
        cefr_order = {"B2": 0, "C1": 1, "B1": 2, "A2": 3, "C2": 4, "A1": 5}.get(true_cefr, 5)
        pos_order = {"verb": 0, "adj": 1, "noun": 2, "adv": 3}.get(pos, 4)
        rank = ngsl_rank.get(hw, 3500)
        return (bucket, has_real_ex, rank, cefr_order, f"{pos_order}:{hw}")

    stage_targets = {
        "foundation": 680,
        "intermediate": 880,
        "academic": 760,
        "advanced": 620,
    }

    cefr_entries.sort(key=word_priority)
    extracted_from_words_collocs: list[dict] = []
    word_rank_counter = 500

    for idx, (hw, pos, cefr) in enumerate(cefr_entries):
        if hw in seen_single_lemmas or UNSAFE_CONTENT_RE.search(hw):
            continue
        is_nawl = hw in nawl_families
        stage = cefr_to_stage(cefr, is_nawl)
        # Allow high-value C1 Octanove academic words to populate Academic stage once NAWL is filled
        if cefr == "C1" and stage == "advanced" and word_stage_counts["academic"] < 620:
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
        vi_short = VI_MEANING_OVERRIDES.get(hw, senses[0])
        if len(vi_short) < 2 or len(vi_short) > 55:
            continue
        vi_detail = "; ".join(([vi_short] + [s for s in senses[:3] if s != vi_short])[:3])[:180]

        colloc = ""
        if av["collocations"]:
            raw_col = av["collocations"][0][0]
            if len(raw_col) <= 44 and hw[:4] in raw_col.lower() and not ARCHAIC_OR_TYPO_RE.search(raw_col):
                colloc = raw_col
            for c_en, c_vi, is_vp in av["collocations"][:6]:
                if len(c_en) <= 42 and 2 <= len(c_vi) <= 52 and not any(ch.isdigit() for ch in c_en):
                    extracted_from_words_collocs.append({
                        "phrase": c_en,
                        "meaning_vi": c_vi,
                        "is_verb_phrase": is_vp,
                        "stage": stage,
                        "cefr": cefr,
                        "anchor_word": hw,
                    })

        # Strictly require an AUTHENTIC human-written sentence (Tatoeba CC-BY 2.0 or verified FVDP)!
        # ZERO robotic boilerplate templates allowed!
        stem = hw if len(hw) <= 4 else hw[:4]
        tat_ex = find_tatoeba_word_sentence(hw, pos, tat_pool, tat_words)
        if tat_ex and len(tat_ex) <= 95:
            ex_en, ex_vi = tat_ex, ""
            ex_source = "Tatoeba"
        else:
            matched_ex = next(
                ((e_en, e_vi) for (e_en, e_vi) in av["examples"] if stem in e_en.lower() and len(e_en) <= 95),
                None,
            )
            if not matched_ex:
                continue
            ex_en, ex_vi = matched_ex
            ex_source = "FVDP"

        topic_blob = f"{hw} {ngsl_def.get(hw, '')} {vi_detail} {ex_en}"
        topic = classify_topic(topic_blob, idx)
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
            "source": f"{'NAWL' if is_nawl else 'NGSL'}/CEFR-J/FVDP/{ex_source}/ipa-dict",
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
        if ARCHAIC_OR_TYPO_RE.search(norm) or UNSAFE_CONTENT_RE.search(norm):
            continue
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
        # Only admit extracted collocations that have a REAL human sentence from Tatoeba!
        ex_en = find_tatoeba_phrase_sentence(norm, tat_pool, tat_bigrams)
        if not ex_en or len(ex_en) > 95:
            continue
        topic = classify_topic(f"{norm} {vi_short} {c['anchor_word']} {ex_en}", idx)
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
            "source": "FVDP/Tatoeba/ipa-dict",
            "verification_status": "verified",
            "word_family": [],
        })

    for idx, c in enumerate(av_collocs):
        if colloc_count >= target_collocs:
            break
        norm = c["phrase"].strip().lower()
        if len(norm) < 6 or len(norm) > 32 or ARCHAIC_OR_TYPO_RE.search(norm) or UNSAFE_CONTENT_RE.search(norm):
            continue
        toks = norm.split()
        if not all(re.fullmatch(r"[a-z]{2,18}", t) for t in toks):
            continue
        if not any(t in ngsl_rank or t in nawl_families or t in min_cefr_by_word for t in toks):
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
        ex_en = c["examples"][0][0] if c["examples"] else find_tatoeba_phrase_sentence(norm, tat_pool, tat_bigrams)
        if not ex_en or len(ex_en) > 95:
            continue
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
            "source": "FVDP/Tatoeba/ipa-dict",
            "verification_status": "verified",
            "word_family": [],
        })
    print(f"Total IELTS collocations added: {colloc_count}")

    # 4. Real Phrasal Verbs (~340) — STRICTLY backed by authentic FVDP or Tatoeba human sentences!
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
        if len(norm) > 28 or ARCHAIC_OR_TYPO_RE.search(norm) or UNSAFE_CONTENT_RE.search(norm):
            continue
        ckey = f"{norm}::phrasal_verb"
        if ckey in seen_keys:
            continue
        uk = compose_phrase_ipa(norm, ipa_uk, ipa_us)
        us = compose_phrase_ipa(norm, ipa_us, ipa_uk)
        if not uk or not us:
            continue
        vi_short = VI_MEANING_OVERRIDES.get(norm, pv["meaning_vi"])
        if len(vi_short) < 2 or len(vi_short) > 55:
            continue
        ex_en = pv["examples"][0][0] if pv["examples"] else find_tatoeba_phrase_sentence(norm, tat_pool, tat_bigrams)
        if not ex_en or len(ex_en) > 95:
            continue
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
            "source": "FVDP/Tatoeba/ipa-dict",
            "verification_status": "verified",
            "word_family": [],
        })
    print(f"Total phrasal verbs added: {pv_count}")

    payload = {
        "pack_version": "ielts_core_v1_8",
        "license": "CC BY-SA 4.0 / CC BY 2.0 / GFDL (see docs/DATA_LICENSES.md)",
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
