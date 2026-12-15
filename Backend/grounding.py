"""
Grounding checks: keep generated text tied to what the owner actually said.

The AI is told never to invent facts; these checks make that enforceable.
- `is_supported(text, source)`: most of the text's meaningful words appear in the source.
- `unsupported_reason(text, facts)`: flags numbers, years, prices, percentages and
  marketing claims that the owner's facts don't contain.
"""
import re
from typing import Iterable, List, Optional

STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "at", "for", "with", "by",
    "from", "as", "is", "are", "was", "were", "be", "been", "it", "its", "this", "that",
    "these", "those", "we", "our", "us", "you", "your", "they", "their", "them", "he", "she",
    "his", "her", "also", "all", "any", "can", "will", "has", "have", "had", "do", "does",
    "not", "no", "so", "if", "into", "out", "up", "about", "over", "under", "every", "each",
    "here", "there", "which", "who", "what", "when", "where", "how", "than", "then", "more",
    "most", "very", "just", "only", "available", "offer", "offers", "offering", "provide",
    "provides", "serve", "serves", "serving", "get", "visit", "customers", "customer", "located",
    "based", "open", "one", "per", "include", "includes", "including", "such", "like", "well",
    "hai", "hain", "ka", "ki", "ke", "aur", "mein", "se", "ko", "bhi",
}

# Claims the owner must have stated themselves before the site may say them.
CLAIM_WORDS = {
    "best", "award", "awarded", "award-winning", "certified", "certification", "licensed",
    "accredited", "guaranteed", "guarantee", "warranty", "renowned", "famous", "leading",
    "top-rated", "top", "number one", "no. 1", "#1", "premium", "luxury", "world-class",
    "expert", "experts", "expertise", "experienced", "skilled", "professional", "professionals",
    "trusted", "reliable", "affordable", "cheapest", "lowest", "quality", "finest", "authentic",
    "organic", "fresh", "freshly", "handmade", "handcrafted", "homemade", "imported",
    "family-owned", "family-run", "since", "established", "founded", "years", "decades",
    "delivery", "deliver", "parking", "wifi", "wi-fi", "free", "discount", "sale",
    "insured", "24/7", "satisfaction", "loved", "favourite", "favorite", "rated", "reviews",
    "one-stop", "personalized", "personalised", "destination", "ultimate", "perfect", "unique",
    "exceptional", "amazing", "excellent", "unmatched", "unbeatable", "state-of-the-art", "modern",
    "cozy", "cosy", "friendly", "welcoming", "relaxing", "delicious", "tasty", "stylish", "elegant",
}

_word = re.compile(r"[a-z0-9]+(?:[-'][a-z0-9]+)*")
_number = re.compile(r"\d+(?:[.,:]\d+)*")


def _norm(text: Optional[str]) -> str:
    return (text or "").lower().replace("’", "'").replace("‘", "'")


def content_words(text: Optional[str]) -> List[str]:
    words = _word.findall(_norm(text))
    return [w.strip("-'") for w in words if len(w) > 2 and w not in STOPWORDS]


def _stem(word: str) -> str:
    for suffix in ("ing", "ers", "er", "ed", "es", "s", "ly"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            return word[: -len(suffix)]
    return word


def is_supported(text: Optional[str], source: Optional[str], min_ratio: float = 0.75) -> bool:
    """True when at least `min_ratio` of the text's meaningful words occur in `source`."""
    words = content_words(text)
    if not words:
        return False
    src = {_stem(w) for w in content_words(source)}
    hits = sum(1 for w in words if _stem(w) in src)
    return hits / len(words) >= min_ratio


def unsupported_reason(text: Optional[str], facts: Iterable[str]) -> Optional[str]:
    """Return why `text` claims something the facts don't support, or None if it's fine."""
    body = _norm(text)
    if not body.strip():
        return None
    fact_text = _norm(" ".join(str(f) for f in facts if f))
    fact_numbers = set(_number.findall(fact_text))
    for n in _number.findall(body):
        if n not in fact_numbers and n.replace(",", "") not in fact_numbers:
            return f"number '{n}' not in owner's details"
    fact_words = set(_word.findall(fact_text))
    fact_words |= {part for w in list(fact_words) for part in re.split(r"[-']", w) if part}
    for claim in CLAIM_WORDS:
        if " " in claim or not claim.isalnum():
            if claim in body and claim not in fact_text:
                return f"claim '{claim}' not in owner's details"
        elif re.search(rf"\b{re.escape(claim)}\b", body) and claim not in fact_words:
            return f"claim '{claim}' not in owner's details"
    return None


def clean_highlights(items, description: str, known: Iterable[str] = ()) -> List[str]:
    """Keep highlights the owner actually stated; drop duplicates of other fields."""
    known_norm = [_norm(k) for k in known if k]
    out: List[str] = []
    seen = set()
    for item in items or []:
        text = re.sub(r"\s+", " ", str(item or "")).strip(" .;,-")
        if len(text) < 3 or len(text) > 140:
            continue
        if not is_supported(text, description, 0.8):
            continue
        key = " ".join(content_words(text))
        if not key or key in seen:
            continue
        # Skip ones that only repeat another field (e.g. the hours or a listed product)
        if any(key == " ".join(content_words(k)) for k in known_norm):
            continue
        seen.add(key)
        out.append(text[:1].upper() + text[1:])
    return out[:8]
