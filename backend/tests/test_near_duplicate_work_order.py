"""No phantom work orders from near-miss (one-character-off) codes."""
import os
import uuid

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.database import Base
from src.models import Operator, ProductionStage, Product, WorkOrder
from src.schemas.scan import ScanRequest
from src.services import serial_number
from src.services.scan import process_scan
from src.utils.barcode import is_one_insert_or_delete_apart

GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"
CLIPPED = "INOT IND 0038219 TLC:305-4726-REVD"
UNRELATED = "INNOT IND 9999999 TLC:111-2222-REVA"
SERIAL_84 = "INNOT IND 0040584 TLC:305-4726-REVD"
SERIAL_82 = "INNOT IND 0040582 TLC:305-4726-REVD"


@pytest.fixture
def ctx(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    # Real generator takes a Postgres advisory lock; SQLite can't.
    counter = iter(range(1, 1000))
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: next(counter))
    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    stage = ProductionStage(id=uuid.uuid4(), stage_name="Cutting", stage_sequence=1)
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1",
                      is_active=True, target_status="not_set")
    db.add_all([op, qi, stage, product])
    db.commit()
    yield db, op, qi, stage, product
    db.close()


def scan(ctx, barcode, **kw):
    db, op, qi, stage, product = ctx
    return process_scan(db, ScanRequest(
        barcode=barcode, stage_id=stage.id, operator_id=op.id,
        quality_inspector_id=qi.id, product_id=product.id, **kw,
    ))


def codes(ctx):
    return sorted(c for (c,) in ctx[0].query(WorkOrder.work_order_code))


def test_is_one_insert_or_delete_apart():
    assert is_one_insert_or_delete_apart(GOOD, CLIPPED)              # delete
    assert is_one_insert_or_delete_apart(CLIPPED, GOOD)              # insert
    assert not is_one_insert_or_delete_apart(SERIAL_84, SERIAL_82)   # substitute = sequential serial
    assert not is_one_insert_or_delete_apart(GOOD, GOOD)             # exact = not a near miss
    assert not is_one_insert_or_delete_apart(GOOD, GOOD[2:])         # two off
    assert not is_one_insert_or_delete_apart(GOOD, UNRELATED)


@pytest.mark.parametrize("existing, scanned", [(GOOD, CLIPPED), (CLIPPED, GOOD)])
def test_missing_or_extra_character_blocks(ctx, existing, scanned):
    """INOT vs INNOT blocks in both directions (missing char and extra char)."""
    scan(ctx, existing, confirm_create=True)
    with pytest.raises(HTTPException) as e:
        scan(ctx, scanned)
    assert e.value.status_code == 409
    assert e.value.detail["code"] == "NEAR_DUPLICATE_WORK_ORDER"
    assert e.value.detail["similar_code"] == existing
    assert codes(ctx) == [existing]


def test_sequential_serial_substitution_does_not_block(ctx):
    """0040584 vs 0040582: same length, one substituted char -> normal new work order."""
    scan(ctx, SERIAL_84)
    resp = scan(ctx, SERIAL_82)
    assert resp.barcode == SERIAL_82
    assert codes(ctx) == sorted([SERIAL_84, SERIAL_82])


def test_near_miss_blocked_without_confirm(ctx):
    scan(ctx, GOOD)
    with pytest.raises(HTTPException) as e:
        scan(ctx, CLIPPED)
    assert e.value.status_code == 409
    assert e.value.detail["code"] == "NEAR_DUPLICATE_WORK_ORDER"
    assert e.value.detail["similar_code"] == GOOD
    assert e.value.detail["scanned_code"] == CLIPPED
    assert GOOD in e.value.detail["message"]
    assert codes(ctx) == [GOOD]


def test_near_miss_allowed_with_confirm(ctx):
    scan(ctx, GOOD)
    scan(ctx, CLIPPED, confirm_create=True)
    assert codes(ctx) == sorted([GOOD, CLIPPED])


def test_exact_duplicate_still_409(ctx):
    scan(ctx, GOOD)
    with pytest.raises(HTTPException) as e:
        scan(ctx, GOOD)
    assert e.value.status_code == 409
    assert "already scanned at this stage" in e.value.detail
    assert codes(ctx) == [GOOD]


def test_no_near_match_creates_normally(ctx):
    scan(ctx, GOOD)
    resp = scan(ctx, UNRELATED)
    assert resp.barcode == UNRELATED
    assert codes(ctx) == sorted([GOOD, UNRELATED])
