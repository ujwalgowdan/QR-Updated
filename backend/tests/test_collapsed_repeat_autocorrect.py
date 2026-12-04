"""Collapsed-repeat recovery helper: unique-repair-only semantics."""
import os

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

from src.utils.barcode import recover_collapsed_repeat

PATTERN = r"INNOT IND \d{7} TLC:\d{3}-\d{4}-REV[A-Z]"
GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"
CLIPPED = "INOT IND 0038219 TLC:305-4726-REVD"


def test_unique_repeat_repair_is_returned():
    assert recover_collapsed_repeat(CLIPPED, PATTERN) == GOOD


def test_ambiguous_repair_returns_none():
    # Both "AAB" and "ABB" match r"A+B+": no unique repair.
    assert recover_collapsed_repeat("AB", r"A+B+") is None


def test_no_pattern_returns_none():
    assert recover_collapsed_repeat(CLIPPED, None) is None
    assert recover_collapsed_repeat(CLIPPED, "") is None


def test_substituted_char_is_not_a_repeat_collapse():
    # Differs from GOOD by a substitution, not a collapsed repeat.
    assert recover_collapsed_repeat("INXOT IND 0038219 TLC:305-4726-REVD", PATTERN) is None


def test_unrelated_code_returns_none():
    assert recover_collapsed_repeat("XXXX IND 0038219 TLC:305-4726-REVD", PATTERN) is None


def test_code_already_matching_needs_no_repair():
    # Doubling any char of a matching code breaks the full match.
    assert recover_collapsed_repeat(GOOD, PATTERN) is None
