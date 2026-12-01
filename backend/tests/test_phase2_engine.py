"""
Appointment & Availability Engine unit tests for SalonAI.
"""
from datetime import date, datetime
from zoneinfo import ZoneInfo
import pytest


def make_slot(h_start: int, h_end: int, tz_str: str = "Asia/Kolkata"):
    tz = ZoneInfo(tz_str)
    d = date(2027, 1, 5)
    return datetime(d.year, d.month, d.day, h_start, 0, tzinfo=tz), \
           datetime(d.year, d.month, d.day, h_end, 0, tzinfo=tz)


def test_slot_no_overlap():
    from app.services.availability_engine import TimeSlot
    s1 = TimeSlot(*make_slot(10, 11))
    bs, be = make_slot(11, 12)
    assert not s1.overlaps(bs, be)


def test_slot_overlap_full():
    from app.services.availability_engine import TimeSlot
    s1 = TimeSlot(*make_slot(10, 12))
    bs, be = make_slot(11, 13)
    assert s1.overlaps(bs, be)


def test_slot_overlap_contained():
    from app.services.availability_engine import TimeSlot
    s1 = TimeSlot(*make_slot(10, 12))
    bs, be = make_slot(10, 11)
    assert s1.overlaps(bs, be)


def test_parse_time_on_date():
    from app.services.availability_engine import AvailabilityEngine
    tz = ZoneInfo("Asia/Kolkata")
    d = date(2027, 1, 5)
    dt = AvailabilityEngine._parse_time_on_date("10:30", d, tz)
    assert dt.hour == 10
    assert dt.minute == 30
    assert dt.tzinfo == tz


def test_booking_reference_format():
    from app.services.appointment_engine import _gen_reference
    for _ in range(20):
        ref = _gen_reference()
        assert ref.startswith("SLN")
        assert len(ref) == 9
        assert ref[3:].isdigit()


def test_booking_error_retryable():
    from app.services.appointment_engine import BookingError
    err = BookingError("SLOT_CONFLICT", "Taken", retryable=True)
    assert err.retryable is True
    assert err.code == "SLOT_CONFLICT"


@pytest.mark.asyncio
async def test_split_shift_business_hours_and_stylist_slots():
    """Verify AvailabilityEngine handles split shifts per weekday for a salon stylist."""
    import uuid
    from unittest.mock import AsyncMock, MagicMock
    from app.models.business import BusinessHours
    from app.models.staff import Service, ServiceCategory, Staff, StaffSchedule, StaffType
    from app.services.availability_engine import AvailabilityEngine

    tenant_id = uuid.uuid4()
    svc_id = uuid.uuid4()
    staff_id = uuid.uuid4()
    service = Service(
        id=svc_id, tenant_id=tenant_id, name="Signature Haircut & Blowdry",
        duration_minutes=30, buffer_minutes=0, category=ServiceCategory.hair, is_active=True,
    )
    stylist = Staff(
        id=staff_id, tenant_id=tenant_id, name="Vikram Rathore",
        staff_type=StaffType.barber, is_active=True,
    )
    bh_morning = BusinessHours(tenant_id=tenant_id, weekday=1, opens_at="10:00", closes_at="11:00", is_closed=False)
    bh_evening = BusinessHours(tenant_id=tenant_id, weekday=1, opens_at="16:00", closes_at="17:00", is_closed=False)
    sched = StaffSchedule(tenant_id=tenant_id, staff_id=staff_id, weekday=1, start_time="10:00", end_time="21:00")

    def make_result(scalar=None, scalars_list=None):
        res = MagicMock()
        res.scalar_one_or_none.return_value = scalar
        sc = MagicMock()
        sc.all.return_value = scalars_list if scalars_list is not None else []
        res.scalars.return_value = sc
        return res

    db = AsyncMock()
    db.execute.side_effect = [
        make_result(scalar=service),
        make_result(scalar=stylist),
        make_result(scalar=None),
        make_result(scalars_list=[bh_morning, bh_evening]),
        make_result(scalar=None),
        make_result(scalars_list=[sched]),
        make_result(scalars_list=[]),
        make_result(scalar=None),
        make_result(scalars_list=[]),
        make_result(scalars_list=[]),
    ]

    engine = AvailabilityEngine(db)
    # 2027-01-05 is a Tuesday (weekday=1)
    out = await engine.get_available_slots(tenant_id, svc_id, date(2027, 1, 5), staff_id=staff_id)
    starts = [s["start"][11:16] for s in out["available_slots"]]
    assert starts == ["10:00", "10:30", "16:00", "16:30"]
