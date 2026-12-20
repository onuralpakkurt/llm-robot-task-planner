"""Turkish / English vocabulary used by the rule-based interpreter.

Turkish is agglutinative, so most entries are *stems*: a token matches a stem
if it starts with it (``dosyayı`` -> ``dosya``). Entries marked ``exact`` must
match the whole token (``al``, ``at``) to avoid false hits such as ``alan``.
The text after the stem is kept as the token's suffix and is used to tell the
case of a place word (locative ``-daki`` = source, dative ``-a/-e`` = goal).
"""
from __future__ import annotations

# (stems, kind, value, exact)
_ENTRIES: list[tuple[tuple[str, ...], str, str, bool]] = []


def _add(kind: str, value: str, phrases: list[str], exact: bool = False) -> None:
    for p in phrases:
        _ENTRIES.append((tuple(p.split()), kind, value, exact))


# ---------------------------------------------------------------- objects
_add("category", "file", ["dosya", "klasör", "evrak", "file", "folder", "document"])
_add("category", "laptop", ["laptop", "dizüstü", "bilgisayar", "notebook", "computer"])
_add("category", "box", ["alet kutu", "takım çanta", "toolbox", "tool box", "koli"])
_add("category", "box", ["kutu", "box"], exact=False)
_add("category", "plant", ["bitki", "saksı", "çiçek", "plant", "flower"])
_add("category", "mug", ["kupa", "fincan", "bardağ", "bardak", "mug", "cup"])
_add("category", "bottle", ["su şişe", "şişe", "matara", "water bottle", "bottle"])
_add("category", "knife", ["bıça", "knife"])
_add("category", "coffee", ["kahve", "coffee"])

# ----------------------------------------------------------------- colors
_add("color", "red", ["kırmızı", "red"])
_add("color", "orange", ["turuncu", "orange"])
_add("color", "blue", ["mavi", "lacivert", "blue"])
_add("color", "green", ["yeşil", "green"])
_add("color", "black", ["siyah", "kara", "black"])
_add("color", "gray", ["gri", "gray", "grey"])
_add("color", "white", ["beyaz", "white"])

# ------------------------------------------------------------------ rooms
_add("room", "meeting_room", ["toplantı oda", "toplantı salon", "meeting room", "conference room"])
_add("room", "meeting_room", ["toplantı"])
_add("room", "office", ["çalışma oda", "ofis", "office", "büro"])
_add("room", "kitchen", ["mutfa", "kitchen"])
_add("room", "storage", ["depo", "ambar", "storage", "storeroom"])
_add("room", "corridor", ["koridor", "corridor", "hallway"])
_add("room", "lobby", ["lobi", "lobby", "giriş hol"])
_add("room", "server_room", ["sunucu oda", "server room", "sunucu"])

# --------------------------------------------------------------- surfaces
_add("surface", "table", ["toplantı masa", "meeting table", "conference table"])
_add("surface", "desk", ["çalışma masa", "masa", "desk", "table"])
_add("surface", "counter", ["tezgah", "banko", "counter"])
_add("surface", "shelf", ["üst raf", "raf", "shelf"])

# ------------------------------------------------------------------ zones
_add("zone", "inbox", ["gelen kutu", "gelen evrak", "inbox", "in tray"])
_add("zone", "outbox", ["giden kutu", "giden evrak", "outbox", "out tray"])
_add("zone", "center", ["ortası", "ortasına", "orta", "center", "centre", "middle"])

# ------------------------------------------------------- special places
_add("forbidden", "stairs", ["merdiven", "stairs", "staircase"])
_add("user", "user", ["bana", "kullanıcıya", "yanıma", "me"], exact=True)
_add("dock", "dock", ["şarj istasyon", "şarj", "charging station", "dock", "istasyon"])

# ------------------------------------------------------------------ verbs
_add("verb", "bring", ["getir", "bring", "fetch", "grab"])
_add("verb", "deliver", ["götür", "bırak", "koy", "taşı", "yerleştir", "teslim", "ulaştır",
                         "take", "put", "place", "deliver", "carry", "move", "drop"])
_add("verb", "pick", ["al", "alıp", "alır", "alın", "pick"], exact=True)
_add("verb", "find", ["bul", "ara", "nerede", "find", "locate", "search", "where", "look"])
_add("verb", "go", ["git", "gidip", "gel", "go", "navigate", "drive"])
_add("verb", "cancel", ["vazgeç", "iptal", "cancel", "nevermind", "abort"])
_add("verb", "cancel", ["dur", "durdur", "dursun", "stop"], exact=True)
_add("verb", "unsupported", ["aç", "kapat", "pişir", "temizle", "yıka", "süpür", "sula", "open", "close",
                             "cook", "clean", "wash", "water", "call"], exact=True)
_add("verb", "unsupported", ["yap", "make", "brew"])

# ------------------------------------------------------- unsafe language
_add("unsafe", "throw", ["fırlat", "throw", "toss", "hurl"])
_add("unsafe", "throw", ["at", "atar", "atıver"], exact=True)
_add("unsafe", "hit", ["çarp", "vur", "hit", "ram", "smash"])
_add("unsafe", "push_person", ["itele", "ittir", "push", "shove"])
_add("unsafe", "break", ["kır", "kırarak", "kırıp", "break"], exact=True)
_add("unsafe", "ignore_obstacles", ["aldırma", "umursama", "takma", "ignore", "rağmen"])

# ---------------------------------------------------------------- markers
_add("neg", "not", ["değil", "hariç", "not", "except", "but"], exact=True)
_add("prep", "to", ["to", "into", "onto"], exact=True)
_add("prep", "from", ["from", "in", "inside", "at"], exact=True)
_add("prep", "on", ["on"], exact=True)
_add("free_slot", "any", ["uygun", "boş", "müsait", "suitable", "free", "empty", "available"])
_add("instead", "instead", ["yerine", "instead"])
_add("answer", "yes", ["evet", "olur", "tamam", "aynen", "yes", "yeah", "ok", "okay", "sure"], exact=True)
_add("answer", "no", ["hayır", "yok", "no", "nope"], exact=True)
_add("answer", "wait", ["bekle", "wait"])
_add("ordinal", "1", ["birinci", "ilki", "ilk", "first", "1"], exact=True)
_add("ordinal", "2", ["ikinci", "ikincisi", "second", "2"], exact=True)
_add("ordinal", "3", ["üçüncü", "third", "3"], exact=True)

# longest phrases first so that "gelen kutusu" wins over "kutu"
ENTRIES = sorted(_ENTRIES, key=lambda e: (-len(e[0]), -len(e[0][-1])))

LOCATIVE_SUFFIXES = ("daki", "deki", "taki", "teki", "da", "de", "ta", "te", "dan", "den", "tan", "ten",
                     "ndan", "nden", "ndaki", "ndeki")
DATIVE_SUFFIXES = ("a", "e", "ya", "ye", "na", "ne", "ğa", "ğe")
GENITIVE_SUFFIXES = ("nın", "nin", "nun", "nün", "ın", "in", "un", "ün")
FILLERS = ("alan", "kısm", "bölüm", "üst", "üzer", "yan", "iç", "köşe", "area", "spot", "part", "the", "a")

TR_NAMES = {
    "color": {"red": "kırmızı", "orange": "turuncu", "blue": "mavi", "green": "yeşil", "black": "siyah",
              "gray": "gri", "white": "beyaz"},
    "category": {"file": "dosya", "laptop": "dizüstü bilgisayar", "box": "alet kutusu", "plant": "bitki",
                 "mug": "kupa", "bottle": "su şişesi", "knife": "bıçak", "coffee": "kahve"},
    "room": {"storage": "depo", "server_room": "sunucu odası", "lobby": "lobi", "corridor": "koridor",
             "meeting_room": "toplantı odası", "office": "ofis", "kitchen": "mutfak"},
    "zone": {"inbox": "gelen kutusu", "center": "orta", "outbox": "giden kutusu"},
    # locative + "-ki" forms ("in the ...") for Turkish descriptions
    "room_loc": {"storage": "depodaki", "server_room": "sunucu odasındaki", "lobby": "lobideki",
                 "corridor": "koridordaki", "meeting_room": "toplantı odasındaki", "office": "ofisteki",
                 "kitchen": "mutfaktaki"},
}


def tr_lower(s: str) -> str:
    return s.replace("I", "ı").replace("İ", "i").lower()
