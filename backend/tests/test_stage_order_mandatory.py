"""Stage-order check follows the Scan page order: Mandatory=Yes stages first, then No.

A No stage never blocks a Yes stage; a Yes stage requires only earlier Yes stages.
Covers both process_scan and the /scan/check-previous-stage endpoint the UI calls.
"""
import asyncio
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
from src.models import Operator, ProductionStage, Product, ProductStage, ScanRecord
from src.routers.scan import check_previous_stage
from src.schemas.scan import ScanRequest
from src.services import serial_number
from src.services.scan import process_scan

CODE = "INNOT IND 0038219 TLC:305-4726-REVD"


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
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1", is_active=True, target_status="not_set")
    # Position: 1 = Yes, 2 = No, 3 = Yes
    layout = [("Cutting", True), ("Sleeving", False), ("Crimping", True)]
    stages = [ProductionStage(id=uuid.uuid4(), stage_name=n, stage_sequence=i) for i, (n, _) in enumerate(layout, 1)]
    links = [ProductStage(id=uuid.uuid4(), product_id=product.id, stage_id=s.id, sequence=i, is_mandatory=m)
             for i, (s, (_, m)) in enumerate(zip(stages, layout), 1)]
    db.add_all([op, qi, product, *stages, *links])
    db.commit()
    yield db, op, qi, product, stages
    db.close()


def scan(ctx, stage):
    db, op, qi, product, _ = ctx
    return process_scan(db, ScanRequest(
        barcode=CODE, stage_id=stage.id, operator_id=op.id,
        quality_inspector_id=qi.id, product_id=product.id,
    ))


def check(ctx, stage):
    db, _, _, product, _ = ctx
    return asyncio.run(check_previous_stage(
        barcode=CODE, stage_id=str(stage.id), product_id=str(product.id), db=db, current_user=None,
    ))


def test_no_stage_at_position_2_does_not_block_yes_stage_at_position_3(ctx):
    db, _, _, _, (yes1, no2, yes3) = ctx
    scan(ctx, yes1)                                   # No stage 2 never scanned
    assert check(ctx, yes3) == {"valid": True, "missing_stages": []}
    resp = scan(ctx, yes3)
    assert resp.stage_name == "Crimping"
    assert db.query(ScanRecord).count() == 2


def test_yes_stage_still_requires_earlier_yes_stages(ctx):
    db, _, _, _, (yes1, no2, yes3) = ctx
    # Existing work order whose Yes stage 1 has no OK scan.
    scan(ctx, yes1)
    db.query(ScanRecord).filter(ScanRecord.stage_id == yes1.id).delete()
    db.commit()

    result = check(ctx, yes3)
    assert result["valid"] is False
    assert [m["stage_name"] for m in result["missing_stages"]] == ["Cutting"]
    with pytest.raises(HTTPException) as e:
        scan(ctx, yes3)
    assert e.value.status_code == 400
    assert "Cutting" in e.value.detail
    assert db.query(ScanRecord).count() == 0


def test_new_work_order_must_start_at_first_yes_stage(ctx):
    _, _, _, _, (yes1, no2, yes3) = ctx
    with pytest.raises(HTTPException) as e:
        scan(ctx, yes3)
    assert e.value.status_code == 400 and "Cutting" in e.value.detail


def test_no_stage_comes_after_all_yes_stages(ctx):
    _, _, _, _, (yes1, no2, yes3) = ctx
    scan(ctx, yes1)
    result = check(ctx, no2)                          # Yes stage 3 is ahead of No stage 2 now
    assert [m["stage_name"] for m in result["missing_stages"]] == ["Crimping"]
    scan(ctx, yes3)
    assert check(ctx, no2)["valid"] is True
    assert scan(ctx, no2).stage_name == "Sleeving"
