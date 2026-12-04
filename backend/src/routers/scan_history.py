"""Per-stage scan counts and day-grouped scan history (all days in IST)."""
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from src.auth.rbac import require_role
from src.database import get_db
from src.models import Operator, ScanRecord, WorkOrder

router = APIRouter(prefix="/api/v1", tags=["scan-history"])

IST = timezone(timedelta(hours=5, minutes=30))
OK_STATUSES = ("ok", "ok_update")


def _ist_today() -> date_cls:
    return datetime.now(IST).date()


def _day_bounds_utc(start: date_cls, end: date_cls):
    """Naive-UTC [lo, hi) covering the IST calendar days start..end inclusive."""
    lo = datetime.combine(start, datetime.min.time(), tzinfo=IST).astimezone(timezone.utc).replace(tzinfo=None)
    hi = datetime.combine(end + timedelta(days=1), datetime.min.time(), tzinfo=IST).astimezone(timezone.utc).replace(tzinfo=None)
    return lo, hi


def _to_ist(ts: datetime) -> datetime:
    return ts.replace(tzinfo=timezone.utc).astimezone(IST)


def _scan_query(db: Session, stage_id: str, product_id: Optional[str], lo: datetime, hi: datetime):
    q = (
        db.query(ScanRecord)
        .join(WorkOrder, ScanRecord.work_order_id == WorkOrder.id)
        .filter(ScanRecord.stage_id == stage_id)
        .filter(ScanRecord.scan_timestamp >= lo)
        .filter(ScanRecord.scan_timestamp < hi)
    )
    if product_id:
        q = q.filter(WorkOrder.product_id == product_id)
    return q


@router.get("/session/stage-today-total")
async def get_stage_today_total(
    stage_id: str = Query(...),
    product_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Total scans done today (IST calendar day) at one stage, all sessions and operators."""
    today = _ist_today()
    lo, hi = _day_bounds_utc(today, today)
    count = _scan_query(db, stage_id, product_id, lo, hi).count()
    return {"count": count, "date": today.isoformat()}


def _resolve_range(range_key: str, from_date: Optional[date_cls], to_date: Optional[date_cls]):
    today = _ist_today()
    if range_key == "today":
        return today, today
    if range_key == "week":
        return today - timedelta(days=today.weekday()), today
    if range_key == "month":
        return today.replace(day=1), today
    if range_key == "6months":
        year, month = today.year, today.month - 6
        if month <= 0:
            month += 12
            year -= 1
        day = min(today.day, 28)
        return date_cls(year, month, day), today
    if range_key == "custom":
        if not from_date or not to_date:
            raise HTTPException(status_code=422, detail="from and to dates are required for a custom range")
        if from_date > to_date:
            raise HTTPException(status_code=422, detail="from date must not be after to date")
        return from_date, to_date
    raise HTTPException(status_code=422, detail="range must be today, week, month, 6months or custom")


@router.get("/scan-history")
async def get_scan_history(
    stage_id: str = Query(...),
    product_id: Optional[str] = Query(None),
    range: str = Query("month"),
    from_date: Optional[date_cls] = Query(None, alias="from"),
    to_date: Optional[date_cls] = Query(None, alias="to"),
    db: Session = Depends(get_db),
    current_user=Depends(require_role("supervisor", "admin")),
):
    """Scans for ONE stage grouped by IST day, newest day first."""
    start, end = _resolve_range(range, from_date, to_date)
    lo, hi = _day_bounds_utc(start, end)
    rows = (
        _scan_query(db, stage_id, product_id, lo, hi)
        .with_entities(ScanRecord.scan_timestamp, ScanRecord.quality_status)
        .all()
    )
    days: dict = {}
    for ts, status in rows:
        local = _to_ist(ts)
        d = days.setdefault(local.date(), {"scans": 0, "ok": 0, "not_ok": 0, "first": local, "last": local})
        d["scans"] += 1
        if status in OK_STATUSES:
            d["ok"] += 1
        else:
            d["not_ok"] += 1
        if local < d["first"]:
            d["first"] = local
        if local > d["last"]:
            d["last"] = local
    result = [
        {
            "date": day.isoformat(),
            "scans": d["scans"],
            "ok": d["ok"],
            "not_ok": d["not_ok"],
            "first_scan": d["first"].strftime("%H:%M"),
            "last_scan": d["last"].strftime("%H:%M"),
        }
        for day, d in sorted(days.items(), reverse=True)
    ]
    return {"from": start.isoformat(), "to": end.isoformat(), "days": result, "total": len(rows)}


@router.get("/scan-history/day")
async def get_scan_history_day(
    stage_id: str = Query(...),
    day: date_cls = Query(...),
    product_id: Optional[str] = Query(None),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user=Depends(require_role("supervisor", "admin")),
):
    """Individual scans of one IST day for one stage, newest first."""
    lo, hi = _day_bounds_utc(day, day)
    q = _scan_query(db, stage_id, product_id, lo, hi)
    total = q.count()
    scans = q.order_by(ScanRecord.scan_timestamp.desc()).limit(limit).all()
    result = []
    for s in scans:
        op = db.query(Operator).filter(Operator.id == s.operator_id).first()
        result.append({
            "id": str(s.id),
            "time": _to_ist(s.scan_timestamp).strftime("%H:%M:%S"),
            "work_order_code": s.work_order.work_order_code,
            "operator_name": op.full_name if op else "Unknown",
            "verdict": "ok" if s.quality_status in OK_STATUSES else "not_ok",
            "quality_status": s.quality_status,
        })
    return {"day": day.isoformat(), "total": total, "scans": result}
