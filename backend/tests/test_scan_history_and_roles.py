"""Per-stage today count, day-grouped scan history (IST) and multi-role operators."""
import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test")

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.database import Base
from src.models import Operator, Product, ProductionStage, ScanRecord, WorkOrder
from src.routers import scan_history as sh
from src.routers.config import (
    OperatorCreateBody, OperatorUpdateBody, create_operator, list_operators, update_operator,
)
from src.services.quality import validate_quality_inspector

IST = timezone(timedelta(hours=5, minutes=30))


def _db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine)()


def _utc(ist_dt):
    return ist_dt.astimezone(timezone.utc).replace(tzinfo=None)


def _seed(db):
    op = Operator(id=uuid.uuid4(), username="abc-op", password_hash="x", full_name="ABC Op", role="operator")
    prod = Product(id=uuid.uuid4(), product_code="ABC-1", product_name="ABC-1", is_active=True, target_status="not_set")
    s1 = ProductionStage(id=uuid.uuid4(), stage_name="ABC Stage 1", stage_sequence=1)
    s2 = ProductionStage(id=uuid.uuid4(), stage_name="ABC Stage 2", stage_sequence=2)
    db.add_all([op, prod, s1, s2])
    db.commit()
    return op, prod, s1, s2


def _scan(db, op, prod, stage, code, when_ist, status="ok"):
    wo = db.query(WorkOrder).filter(WorkOrder.work_order_code == code).first()
    if not wo:
        wo = WorkOrder(id=uuid.uuid4(), work_order_code=code, serial_number="1", product_id=prod.id)
        db.add(wo)
        db.flush()
    db.add(ScanRecord(id=uuid.uuid4(), work_order_id=wo.id, stage_id=stage.id, operator_id=op.id,
                      scan_type="normal", quality_status=status, scan_timestamp=_utc(when_ist)))
    db.commit()


def test_today_total_is_per_stage_and_uses_ist_day():
    db = _db()
    op, prod, s1, s2 = _seed(db)
    now = datetime.now(IST)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0001", midnight + timedelta(minutes=5))
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0002", midnight + timedelta(seconds=1), "not_ok")
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0003", midnight - timedelta(minutes=5))
    _scan(db, op, prod, s2, "ABC MOCK WORK ORDER 0001", midnight + timedelta(minutes=9))
    r1 = asyncio.run(sh.get_stage_today_total(stage_id=str(s1.id), product_id=str(prod.id), db=db))
    r2 = asyncio.run(sh.get_stage_today_total(stage_id=str(s2.id), product_id=None, db=db))
    assert r1["count"] == 2 and r2["count"] == 1
    assert r1["date"] == now.date().isoformat()


def test_history_groups_by_day_for_one_stage_and_ranges():
    db = _db()
    op, prod, s1, s2 = _seed(db)
    today = datetime.now(IST).replace(hour=10, minute=0, second=0, microsecond=0)
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0001", today)
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0002", today + timedelta(minutes=30), "not_ok")
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0003", today - timedelta(days=1), "ok_update")
    _scan(db, op, prod, s1, "ABC MOCK WORK ORDER 0004", today - timedelta(days=100))
    _scan(db, op, prod, s2, "ABC MOCK WORK ORDER 0009", today)
    sid = str(s1.id)

    def hist(**kw):
        return asyncio.run(sh.get_scan_history(stage_id=sid, product_id=None, db=db, current_user=None,
                                               from_date=kw.get("from_date"), to_date=kw.get("to_date"),
                                               range=kw.get("range", "month")))

    d = hist(range="today")
    assert [x["scans"] for x in d["days"]] == [2]
    assert d["days"][0]["ok"] == 1 and d["days"][0]["not_ok"] == 1
    assert d["days"][0]["first_scan"] == "10:00" and d["days"][0]["last_scan"] == "10:30"

    six = hist(range="6months")
    assert six["total"] == 4
    assert [x["date"] for x in six["days"]] == sorted((x["date"] for x in six["days"]), reverse=True)

    cust = hist(range="custom", from_date=(today - timedelta(days=1)).date(), to_date=today.date())
    assert cust["total"] == 3

    day = asyncio.run(sh.get_scan_history_day(stage_id=sid, day=today.date(), product_id=None, limit=500,
                                              db=db, current_user=None))
    assert day["total"] == 2 and day["scans"][0]["time"] == "10:30:00" and day["scans"][0]["verdict"] == "not_ok"


def test_one_person_can_hold_all_three_roles():
    db = _db()
    created = asyncio.run(create_operator(
        OperatorCreateBody(username="abc1", password="abc1", full_name="ABC Person", role="operator",
                           extra_roles=["supervisor", "quality_inspector"]),
        db=db, current_user=None))
    assert set(created["roles"]) == {"operator", "supervisor", "quality_inspector"}
    for role in ("operator", "supervisor", "quality_inspector"):
        names = [o["username"] for o in asyncio.run(list_operators(role=role, is_active=None, db=db))["operators"]]
        assert "abc1" in names
    assert validate_quality_inspector(db, uuid.UUID(created["id"])).username == "abc1"

    kept = asyncio.run(update_operator(created["id"], OperatorUpdateBody(full_name="ABC P2"), db=db, current_user=None))
    assert len(kept["roles"]) == 3
    cleared = asyncio.run(update_operator(created["id"], OperatorUpdateBody(extra_roles=[]), db=db, current_user=None))
    assert cleared["roles"] == ["operator"]
    with pytest.raises(Exception):
        asyncio.run(update_operator(created["id"], OperatorUpdateBody(extra_roles=["admin"]), db=db, current_user=None))
