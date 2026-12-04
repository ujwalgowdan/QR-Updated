"""Work-order code format validation (clipped-scan regression).

A scanner dropping the first char turned "INNOT IND ..." into "INOT IND ...",
which was silently accepted as a new work order. Products with a
validation_regex must reject it; products without one keep length-only checks.
"""
import os
import uuid

# Settings are required at import time; engine creation is lazy (never connects).
os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.database import Base
from src.models import Operator, ProductionStage, Product, WorkOrder
from src.schemas.scan import ScanRequest
from src.services.scan import process_scan
from src.utils.barcode import matches_code_format

PATTERN = r"INNOT IND \d{7} TLC:\d{3}-\d{4}-REV[A-Z]"
GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"
CLIPPED = "INOT IND 0038219 TLC:305-4726-REVD"


@pytest.fixture
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def _setup(db, pattern):
    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    stage = ProductionStage(id=uuid.uuid4(), stage_name="Cutting", stage_sequence=1)
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1",
                      is_active=True, target_status="not_set", validation_regex=pattern)
    db.add_all([op, stage, product])
    db.commit()
    return op, stage, product


def _scan(db, op, stage, product, barcode):
    return process_scan(db, ScanRequest(
        barcode=barcode, stage_id=stage.id, operator_id=op.id, product_id=product.id,
    ))


def _format_error(db, *args):
    """Return the 400 detail if the format check rejected the scan, else None."""
    try:
        _scan(db, *args)
    except HTTPException as e:
        if "Invalid work order code" in str(e.detail):
            assert e.status_code == 400
            return e.detail
    return None


def test_matches_code_format():
    assert matches_code_format(GOOD, PATTERN)
    assert not matches_code_format(CLIPPED, PATTERN)
    assert not matches_code_format(GOOD + "X", PATTERN)  # full match, not prefix
    assert matches_code_format(CLIPPED, None)
    assert matches_code_format(CLIPPED, "")


def test_clipped_code_auto_corrected_and_audited(db, monkeypatch):
    from src.services import serial_number
    _c = iter(range(1, 1000))
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: next(_c))
    """A single collapsed repeat (INOT -> INNOT) is corrected automatically;
    the raw scanned code is kept on the scan record for audit."""
    from src.models import ScanRecord

    op, stage, product = _setup(db, PATTERN)
    from src.schemas.scan import ScanRequest as SR
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    db.add(qi)
    db.commit()
    response = process_scan(db, SR(
        barcode=CLIPPED, stage_id=stage.id, operator_id=op.id,
        product_id=product.id, quality_inspector_id=qi.id,
    ))
    wo = db.query(WorkOrder).one()
    assert wo.work_order_code == GOOD
    assert response.barcode == GOOD
    assert CLIPPED in response.message and "auto-corrected" in response.message
    scan = db.query(ScanRecord).one()
    assert scan.original_scanned_code == CLIPPED


def test_unrecoverable_code_still_rejected_and_not_stored(db):
    op, stage, product = _setup(db, PATTERN)
    detail = _format_error(db, op, stage, product, "XXXX IND 0038219 TLC:305-4726-REVD")
    assert detail is not None
    assert db.query(WorkOrder).count() == 0


def test_correct_code_passes_format_check(db):
    op, stage, product = _setup(db, PATTERN)
    assert _format_error(db, op, stage, product, GOOD) is None


def test_lowercase_scan_normalized_before_match(db):
    op, stage, product = _setup(db, PATTERN)
    assert _format_error(db, op, stage, product, GOOD.lower()) is None


def test_no_pattern_keeps_length_only_behavior(db):
    op, stage, product = _setup(db, None)
    assert _format_error(db, op, stage, product, CLIPPED) is None
    with pytest.raises(ValidationError):
        ScanRequest(barcode="TOO-SHORT", stage_id=stage.id, operator_id=op.id)
