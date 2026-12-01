"""
Availability Engine — core salon slot generation logic.
Voice-provider independent. Pure Python + PostgreSQL.
"""
import uuid
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.appointment import (
    Appointment, AppointmentHold, AppointmentStatus, HoldStatus,
)
from app.models.business import BusinessHoliday, BusinessHours
from app.models.staff import Service, Staff, StaffBreak, StaffLeave, StaffSchedule, StaffService


class AvailabilityError(Exception):
    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(message)


class TimeSlot:
    """A candidate appointment slot."""
    def __init__(self, start: datetime, end: datetime):
        self.start = start
        self.end = end

    def overlaps(self, other_start: datetime, other_end: datetime) -> bool:
        return self.start < other_end and self.end > other_start

    def to_dict(self) -> dict:
        return {
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
        }


class AvailabilityEngine:
    """Stateless salon availability calculator."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_available_slots(
        self,
        tenant_id: uuid.UUID,
        service_id: uuid.UUID,
        requested_date: date,
        staff_id: uuid.UUID | None = None,
        timezone_str: str = "Asia/Kolkata",
    ) -> dict:
        tz = ZoneInfo(timezone_str)
        service = await self._get_service(tenant_id, service_id)
        staff_list = await self._resolve_staff(tenant_id, service_id, staff_id)
        if not staff_list:
            raise AvailabilityError("NO_STAFF", "No available stylist for this service")

        bh_windows = await self._check_business_hours(tenant_id, requested_date)
        await self._check_holiday(tenant_id, requested_date)

        all_slots: list[TimeSlot] = []
        for staff in staff_list:
            slots = await self._get_staff_slots(
                tenant_id=tenant_id,
                staff=staff,
                service=service,
                requested_date=requested_date,
                tz=tz,
                business_hours=bh_windows,
            )
            all_slots.extend(slots)

        seen: dict[str, TimeSlot] = {}
        for slot in all_slots:
            key = slot.start.isoformat()
            if key not in seen or slot.end < seen[key].end:
                seen[key] = slot
        unique_slots = sorted(seen.values(), key=lambda s: s.start)

        return {
            "success": True,
            "tenant_id": str(tenant_id),
            "service_id": str(service_id),
            "service_name": service.name,
            "duration_minutes": service.duration_minutes,
            "date": requested_date.isoformat(),
            "timezone": timezone_str,
            "available_slots": [s.to_dict() for s in unique_slots],
            "total_slots": len(unique_slots),
        }

    async def _get_service(self, tenant_id: uuid.UUID, service_id: uuid.UUID) -> Service:
        result = await self.db.execute(
            select(Service).where(
                Service.id == service_id,
                Service.tenant_id == tenant_id,
                Service.is_active == True,
            )
        )
        service = result.scalar_one_or_none()
        if not service:
            raise AvailabilityError("SERVICE_NOT_FOUND", "Service not found or inactive")
        return service

    async def _resolve_staff(
        self,
        tenant_id: uuid.UUID,
        service_id: uuid.UUID,
        staff_id: uuid.UUID | None,
    ) -> list[Staff]:
        if staff_id:
            staff_res = await self.db.execute(
                select(Staff).where(
                    Staff.id == staff_id,
                    Staff.tenant_id == tenant_id,
                    Staff.is_active == True,
                )
            )
            staff = staff_res.scalar_one_or_none()
            if not staff:
                raise AvailabilityError(
                    "STAFF_NOT_AVAILABLE",
                    "Selected stylist cannot perform this service or is inactive",
                )

            any_mapping = (
                await self.db.execute(
                    select(StaffService.id).where(
                        StaffService.tenant_id == tenant_id,
                        StaffService.staff_id == staff_id,
                    ).limit(1)
                )
            ).scalar_one_or_none()
            if not any_mapping:
                return [staff]

            matched_mapping = (
                await self.db.execute(
                    select(StaffService.id).where(
                        StaffService.tenant_id == tenant_id,
                        StaffService.staff_id == staff_id,
                        StaffService.service_id == service_id,
                    ).limit(1)
                )
            ).scalar_one_or_none()
            if not matched_mapping:
                raise AvailabilityError(
                    "STAFF_NOT_AVAILABLE",
                    "Selected stylist does not offer this service or is inactive",
                )
            return [staff]

        result = await self.db.execute(
            select(Staff).join(
                StaffService,
                and_(
                    StaffService.staff_id == Staff.id,
                    StaffService.service_id == service_id,
                    StaffService.tenant_id == tenant_id,
                ),
            ).where(
                Staff.tenant_id == tenant_id,
                Staff.is_active == True,
            )
        )
        mapped_staff = list(result.scalars().all())
        if mapped_staff:
            return mapped_staff

        all_active = list(
            (
                await self.db.execute(
                    select(Staff).where(Staff.tenant_id == tenant_id, Staff.is_active == True)
                )
            ).scalars().all()
        )
        return all_active

    async def _check_business_hours(self, tenant_id: uuid.UUID, d: date) -> list[BusinessHours]:
        weekday = d.weekday()
        result = await self.db.execute(
            select(BusinessHours).where(
                BusinessHours.tenant_id == tenant_id,
                BusinessHours.weekday == weekday,
            )
        )
        rows = list(result.scalars().all())
        if not rows:
            return []
        open_rows = [bh for bh in rows if not bh.is_closed and bh.opens_at and bh.closes_at]
        if not open_rows and any(bh.is_closed for bh in rows):
            raise AvailabilityError("BUSINESS_CLOSED", "Salon is closed on this day")
        return open_rows

    async def _check_holiday(self, tenant_id: uuid.UUID, d: date):
        result = await self.db.execute(
            select(BusinessHoliday).where(
                BusinessHoliday.tenant_id == tenant_id,
                BusinessHoliday.holiday_date == d,
            )
        )
        if result.scalar_one_or_none():
            raise AvailabilityError("HOLIDAY", "Salon is closed on this date (holiday)")

    async def _get_staff_slots(
        self,
        tenant_id: uuid.UUID,
        staff: Staff,
        service: Service,
        requested_date: date,
        tz: ZoneInfo,
        business_hours: list[BusinessHours] | None = None,
    ) -> list[TimeSlot]:
        weekday = requested_date.weekday()

        result = await self.db.execute(
            select(StaffSchedule).where(
                StaffSchedule.staff_id == staff.id,
                StaffSchedule.tenant_id == tenant_id,
                StaffSchedule.weekday == weekday,
            )
        )
        schedules = list(result.scalars().all())
        if not schedules:
            return []

        staff_windows = [
            (
                self._parse_time_on_date(sched.start_time, requested_date, tz),
                self._parse_time_on_date(sched.end_time, requested_date, tz),
            )
            for sched in schedules
        ]

        if business_hours:
            bh_ranges = [
                (
                    self._parse_time_on_date(bh.opens_at, requested_date, tz),
                    self._parse_time_on_date(bh.closes_at, requested_date, tz),
                )
                for bh in business_hours
                if bh.opens_at and bh.closes_at
            ]
            work_windows: list[tuple[datetime, datetime]] = []
            for ws, we in staff_windows:
                for bs, be in bh_ranges:
                    start = max(ws, bs)
                    end = min(we, be)
                    if start < end:
                        work_windows.append((start, end))
            work_windows.sort(key=lambda w: w[0])
        else:
            work_windows = sorted(staff_windows, key=lambda w: w[0])

        if not work_windows:
            return []

        result = await self.db.execute(
            select(StaffBreak).where(
                StaffBreak.staff_id == staff.id,
                StaffBreak.tenant_id == tenant_id,
                StaffBreak.weekday == weekday,
            )
        )
        breaks = result.scalars().all()
        blocked_ranges: list[tuple[datetime, datetime]] = []
        for brk in breaks:
            bs = self._parse_time_on_date(brk.start_time, requested_date, tz)
            be = self._parse_time_on_date(brk.end_time, requested_date, tz)
            blocked_ranges.append((bs, be))

        day_start = datetime.combine(requested_date, time.min).replace(tzinfo=tz)
        day_end = datetime.combine(requested_date, time.max).replace(tzinfo=tz)
        result = await self.db.execute(
            select(StaffLeave).where(
                StaffLeave.staff_id == staff.id,
                StaffLeave.tenant_id == tenant_id,
                StaffLeave.starts_at <= day_end,
                StaffLeave.ends_at >= day_start,
            )
        )
        if result.scalar_one_or_none():
            return []

        result = await self.db.execute(
            select(Appointment).where(
                Appointment.staff_id == staff.id,
                Appointment.tenant_id == tenant_id,
                Appointment.starts_at < day_end,
                Appointment.ends_at > day_start,
                Appointment.status.in_([
                    AppointmentStatus.pending,
                    AppointmentStatus.confirmed,
                ]),
            )
        )
        for appt in result.scalars().all():
            blocked_ranges.append((appt.starts_at, appt.ends_at))

        now = datetime.now(tz=tz)
        result = await self.db.execute(
            select(AppointmentHold).where(
                AppointmentHold.staff_id == staff.id,
                AppointmentHold.tenant_id == tenant_id,
                AppointmentHold.starts_at < day_end,
                AppointmentHold.ends_at > day_start,
                AppointmentHold.status == HoldStatus.active,
                AppointmentHold.expires_at > now,
            )
        )
        for hold in result.scalars().all():
            blocked_ranges.append((hold.starts_at, hold.ends_at))

        duration = timedelta(minutes=service.duration_minutes)
        buffer = timedelta(minutes=service.buffer_minutes)
        step = duration + buffer

        slots: list[TimeSlot] = []
        now_utc = datetime.now(tz=ZoneInfo("UTC"))

        for work_start, work_end in work_windows:
            cursor = work_start
            while cursor + duration <= work_end:
                slot_end = cursor + duration
                slot = TimeSlot(cursor, slot_end)

                if slot_end <= now_utc:
                    cursor += step
                    continue

                is_blocked = any(
                    slot.overlaps(bs, be) for bs, be in blocked_ranges
                )
                if not is_blocked:
                    slots.append(slot)

                cursor += step

        return slots

    @staticmethod
    def _parse_time_on_date(time_str: str, d: date, tz: ZoneInfo) -> datetime:
        h, m = map(int, time_str.split(":"))
        return datetime(d.year, d.month, d.day, h, m, tzinfo=tz)
