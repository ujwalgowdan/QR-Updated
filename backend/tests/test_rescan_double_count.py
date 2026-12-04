"""Incident regression: a clipped first scan must not double production counts.

Plays the real sequence through process_scan, then reads the same count
endpoints the Scan page uses (/session/today-count, /session/latest total_count,
/session/products-today-counts).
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
from src.models import Operator, ProductionStage, Product, ProductStage, WorkOrder
from src.routers.session import get_today_count, get_latest_scans, get_products_today_counts
from src.schemas.scan import ScanRequest
from src.services import serial_number
from src.services.scan import process_scan

PATTERN = r"INNOT IND \d{7} TLC:\d{3}-\d{4}-REV[A-Z]"
GOOD = "INNOT IND 0038219 TLC:305-4726-REVD"
CLIPPED = "INOT IND 0038219 TLC:305-4726-REVD"


def _db(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    counter = iter(range(1, 1000))
    # Real generator takes a Postgres advisory lock; SQLite can't.
    monkeypatch.setattr(serial_number, "generate_serial_number", lambda _db: next(counter))
    return sessionmaker(bind=engine)()


def _setup(db, pattern, n_stages):
    op = Operator(id=uuid.uuid4(), username="op", password_hash="x", full_name="Op", role="operator")
    qi = Operator(id=uuid.uuid4(), username="qi", password_hash="x", full_name="QI", role="quality_inspector")
    product = Product(id=uuid.uuid4(), product_code="P1", product_name="P1",
                      is_active=True, target_status="not_set", validation_regex=pattern)
    stages = [ProductionStage(id=uuid.uuid4(), stage_name=f"S{i}", stage_sequence=i) for i in range(1, n_stages + 1)]
    links = [ProductStage(id=uuid.uuid4(), product_id=product.id, stage_id=s.id, sequence=s.stage_sequence)
             for s in stages]
    db.add_all([op, qi, product, *stages, *links])
    db.commit()
    return op, qi, product, stages


def _scan(db, op, qi, product, stage, barcode):
    return process_scan(db, ScanRequest(
        barcode=barcode, stage_id=stage.id, operator_id=op.id,
        quality_inspector_id=qi.id, product_id=product.id,
    ))


def _assert_counts_are_one(db, product, stage):
    pid, sid = str(product.id), str(stage.id)
    today = asyncio.run(get_today_count(stage_id=sid, operator_id=None, product_id=pid, db=db))
    latest = asyncio.run(get_latest_scans(limit=10, stage_id=sid, operator_id=None, product_id=pid, db=db))
    per_product = asyncio.run(get_products_today_counts(db=db))
    assert today["unique_work_orders"] == 1
    assert latest["total_count"] == 1
    assert per_product["counts"] == [{"product_id": pid, "count": 1}]
    assert [c for (c,) in db.query(WorkOrder.work_order_code)] == [GOOD]


def test_incident_with_pattern(monkeypatch):
    db = _db(monkeypatch)
    op, qi, product, (stage,) = _setup(db, PATTERN, 1)

    _scan(db, op, qi, product, stage, CLIPPED)        # clipped first scan auto-corrected to GOOD

    with pytest.raises(HTTPException) as e:           # correct rescan = duplicate at this stage
        _scan(db, op, qi, product, stage, GOOD)
    assert e.value.status_code == 409

    with pytest.raises(HTTPException) as e:           # another rescan of the same code
        _scan(db, op, qi, product, stage, GOOD)
    assert e.value.status_code == 409

    _assert_counts_are_one(db, product, stage)


def test_incident_without_pattern_near_miss(monkeypatch):
    """No pattern: the clipped scan at a later stage is caught by the near-miss check."""
    db = _db(monkeypatch)
    op, qi, product, (s1, s2) = _setup(db, None, 2)
    _scan(db, op, qi, product, s1, GOOD)              # work order already exists from stage 1

    with pytest.raises(HTTPException) as e:           # clipped scan at stage 2, no confirm_create
        _scan(db, op, qi, product, s2, CLIPPED)
    assert e.value.status_code == 409
    assert e.value.detail["similar_code"] == GOOD

    _scan(db, op, qi, product, s2, GOOD)              # correct code accepted once

    with pytest.raises(HTTPException) as e:
        _scan(db, op, qi, product, s2, GOOD)
    assert e.value.status_code == 409

    _assert_counts_are_one(db, product, s2)
