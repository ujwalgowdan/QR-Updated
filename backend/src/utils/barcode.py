"""Barcode normalization shared by every code path that reads or writes
``work_orders.work_order_code``.

Mirrors the rules in ``frontend/src/components/scan/BarcodeInput.tsx`` and adds
the GS1 group separator (\\u001D) which scanners frequently emit between
fields.
"""
import re

_WHITESPACE = re.compile(r"\s+")
_GS1_SEPARATOR = ""


def normalize_barcode(value: str) -> str:
    """Return a canonical form of ``value`` suitable for equality lookups.

    - replaces CR / LF / TAB / GS1 separator with a single space
    - collapses runs of whitespace
    - trims and uppercases
    - replaces ``;`` with ``:``
    """
    if value is None:
        return value
    v = (
        value
        .replace("\r", " ")
        .replace("\n", " ")
        .replace("\t", " ")
        .replace(_GS1_SEPARATOR, " ")
    )
    v = _WHITESPACE.sub(" ", v).strip().upper()
    return v.replace(";", ":")


def matches_code_format(code: str, pattern) -> bool:
    """True if ``code`` fully matches the product's ``validation_regex``.

    No pattern configured -> True (caller keeps the length-only check).
    Patterns are matched against the normalized (uppercased) code.
    """
    if not pattern:
        return True
    return re.fullmatch(pattern, code) is not None


def is_one_insert_or_delete_apart(a: str, b: str) -> bool:
    """True if ``a`` and ``b`` differ by exactly one missing or extra character.

    Same-length codes never match: a single substituted character is a normal
    sequential serial (0040584 vs 0040582), not a clipped scan.
    """
    if abs(len(a) - len(b)) != 1:
        return False
    if len(a) > len(b):
        a, b = b, a
    i = 0
    while i < len(a) and a[i] == b[i]:
        i += 1
    return a[i:] == b[i + 1:]


def recover_collapsed_repeat(code, pattern):
    """Return ``code`` with exactly one character re-doubled when that is the
    UNIQUE repair that makes it match ``pattern``; otherwise None.

    Tablet keyboard layers collapse fast repeated keystrokes ("INNOT" arrives
    as "INOT") before the browser ever sees them, so no input-side handling
    can prevent it. The repair is only offered when unambiguous: zero or two
    or more distinct doubled candidates matching means None.
    """
    if not pattern or not code:
        return None
    candidates = set()
    for i in range(len(code)):
        candidate = code[:i] + code[i] + code[i:]
        if re.fullmatch(pattern, candidate):
            candidates.add(candidate)
    if len(candidates) == 1:
        return candidates.pop()
    return None
