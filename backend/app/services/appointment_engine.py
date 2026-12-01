"""
Appointment Engine — atomic salon booking, rescheduling, cancellation.
Wraps DB transactions with conflict prevention.
"""
import random
import string
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.appointment import (
    ActorType, Appointment, AppointmentEvent, AppointmentHold, AppointmentSource,
    AppointmentStatus, Customer, HoldStatus,
)
from app.services.availability_engine import AvailabilityEngine


def _gen_reference() -> str:
    return "SLN" + "".join(random.choices(string.digits, k=6))


class BookingError(Exception):
    def __init__(self, code: str, message: str, retryable: bool = False):
        self.code = code
        self.message = message
        self.retryable = retryable
        super().__init__(message)


class AppointmentEngine:
    """All salon appointment write operations go through here."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.availability = AvailabilityEngine(db)

    async def get_or_create_customer(
        self,
        tenant_id: uuid.UUID,
        full_name: str,
        phone: str | None = None,
        email: str | None = None,
    ) -> Customer:
        if phone:
            result = await self.db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.phone == phone,
                )
            )
            existing = result.scalar_one_or_none()
            if existing:
                existing.full_name = full_name
                return existing

        customer = Customer(
            tenant_id=tenant_id,
            full_name=full_name,
            phone=phone,
            email=email,
        )
        self.db.add(customer)
        await self.db.flush()
        return customer

    async def create_appointment(
        self,
        tenant_id: uuid.UUID,
        customer_id: uuid.UUID,
        service_id: uuid.UUID,
        staff_id: uuid.UUID | None,
        starts_at: datetime,
        ends_at: datetime,
        source: AppointmentSource = AppointmentSource.dashboard,
        notes: str | None = None,
        actor_id: str | None = None,
        hold_id: uuid.UUID | None = None,
    ) -> Appointment:
        await self._assert_slot_free(tenant_id, staff_id, starts_at, ends_at)

        if hold_id:
            await self._release_hold(hold_id, tenant_id)

        appt = Appointment(
            tenant_id=tenant_id,
            customer_id=customer_id,
            service_id=service_id,
            staff_id=staff_id,
            starts_at=starts_at,
            ends_at=ends_at,
            status=AppointmentStatus.confirmed,
            source=source,
            notes=notes,
            booking_reference=_gen_reference(),
        )
        self.db.add(appt)
        try:
            await self.db.flush()
        except IntegrityError:
            raise BookingError(
                "SLOT_CONFLICT",
                "The selected slot is no longer available. Please choose another time.",
                retryable=True,
            )

        await self._log_event(
            tenant_id=tenant_id,
            appointment_id=appt.id,
            event_type="created",
            old_values=None,
            new_values={
                "status": "confirmed",
                "starts_at": starts_at.isoformat(),
                "ends_at": ends_at.isoformat(),
                "source": source,
            },
            actor_type=ActorType.ai_agent if source == AppointmentSource.voice else ActorType.staff,
            actor_id=actor_id,
        )
        await self.db.refresh(appt)
        return appt

    async def reschedule_appointment(
        self,
        tenant_id: uuid.UUID,
        appointment_id: uuid.UUID,
        new_starts_at: datetime,
        new_ends_at: datetime,
        actor_id: str | None = None,
        actor_type: ActorType = ActorType.staff,
    ) -> Appointment:
        result = await self.db.execute(
            select(Appointment).where(
                Appointment.id == appointment_id,
                Appointment.tenant_id == tenant_id,
            )
        )
        appt = result.scalar_one_or_none()
        if not appt:
            raise BookingError("NOT_FOUND", "Appointment not found")
        if appt.status in (AppointmentStatus.cancelled, AppointmentStatus.completed):
            raise BookingError("INVALID_STATUS", f"Cannot reschedule a {appt.status} appointment")

        await self._assert_slot_free(
            tenant_id, appt.staff_id, new_starts_at, new_ends_at,
            exclude_appointment_id=appointment_id,
        )

        old = {
            "starts_at": appt.starts_at.isoformat(),
            "ends_at": appt.ends_at.isoformat(),
            "status": appt.status,
        }
        appt.starts_at = new_starts_at
        appt.ends_at = new_ends_at
        appt.status = AppointmentStatus.confirmed
        await self.db.flush()

        await self._log_event(
            tenant_id, appointment_id, "rescheduled", old,
            {"starts_at": new_starts_at.isoformat(), "status": "confirmed"},
            actor_type, actor_id,
        )
        await self.db.refresh(appt)
        return appt

    async def cancel_appointment(
        self,
        tenant_id: uuid.UUID,
        appointment_id: uuid.UUID,
        actor_id: str | None = None,
        actor_type: ActorType = ActorType.staff,
        reason: str | None = None,
    ) -> Appointment:
        result = await self.db.execute(
            select(Appointment).where(
                Appointment.id == appointment_id,
                Appointment.tenant_id == tenant_id,
            )
        )
        appt = result.scalar_one_or_none()
        if not appt:
            raise BookingError("NOT_FOUND", "Appointment not found")
        if appt.status == AppointmentStatus.cancelled:
            raise BookingError("ALREADY_CANCELLED", "Appointment is already cancelled")
        if appt.status == AppointmentStatus.completed:
            raise BookingError("INVALID_STATUS", "Cannot cancel a completed appointment")

        old_status = appt.status
        appt.status = AppointmentStatus.cancelled
        if reason and appt.notes:
            appt.notes = f"{appt.notes}\nCancelled: {reason}"
        elif reason:
            appt.notes = f"Cancelled: {reason}"
        await self.db.flush()

        await self._log_event(
            tenant_id, appointment_id, "cancelled",
            {"status": old_status},
            {"status": "cancelled", "reason": reason},
            actor_type, actor_id,
        )
        await self.db.refresh(appt)
        return appt

    async def create_hold(
        self,
        tenant_id: uuid.UUID,
        service_id: uuid.UUID,
        staff_id: uuid.UUID | None,
        starts_at: datetime,
        ends_at: datetime,
        session_id: str | None = None,
        hold_minutes: int = 5,
    ) -> AppointmentHold:
        await self._assert_slot_free(tenant_id, staff_id, starts_at, ends_at)

        now = datetime.now(tz=timezone.utc)
        hold = AppointmentHold(
            tenant_id=tenant_id,
            service_id=service_id,
            staff_id=staff_id,
            starts_at=starts_at,
            ends_at=ends_at,
            expires_at=now + timedelta(minutes=hold_minutes),
            status=HoldStatus.active,
            session_id=session_id,
        )
        self.db.add(hold)
        await self.db.flush()
        await self.db.refresh(hold)
        return hold

    async def release_hold(self, hold_id: uuid.UUID, tenant_id: uuid.UUID):
        await self._release_hold(hold_id, tenant_id)

    async def _assert_slot_free(
        self,
        tenant_id: uuid.UUID,
        staff_id: uuid.UUID | None,
        starts_at: datetime,
        ends_at: datetime,
        exclude_appointment_id: uuid.UUID | None = None,
    ):
        if staff_id is None:
            return

        q = select(Appointment).where(
            Appointment.tenant_id == tenant_id,
            Appointment.staff_id == staff_id,
            Appointment.starts_at < ends_at,
            Appointment.ends_at > starts_at,
            Appointment.status.in_([
                AppointmentStatus.pending,
                AppointmentStatus.confirmed,
            ]),
        )
        if exclude_appointment_id:
            q = q.where(Appointment.id != exclude_appointment_id)

        result = await self.db.execute(q)
        conflict = result.scalar_one_or_none()
        if conflict:
            raise BookingError(
                "SLOT_CONFLICT",
                "The selected slot is no longer available. Please choose another time.",
                retryable=True,
            )

    async def _release_hold(self, hold_id: uuid.UUID, tenant_id: uuid.UUID):
        result = await self.db.execute(
            select(AppointmentHold).where(
                AppointmentHold.id == hold_id,
                AppointmentHold.tenant_id == tenant_id,
            )
        )
        hold = result.scalar_one_or_none()
        if hold and hold.status == HoldStatus.active:
            hold.status = HoldStatus.converted
            await self.db.flush()

    async def _log_event(
        self,
        tenant_id: uuid.UUID,
        appointment_id: uuid.UUID,
        event_type: str,
        old_values: dict | None,
        new_values: dict | None,
        actor_type: ActorType,
        actor_id: str | None,
    ):
        evt = AppointmentEvent(
            tenant_id=tenant_id,
            appointment_id=appointment_id,
            event_type=event_type,
            old_values=old_values,
            new_values=new_values,
            actor_type=actor_type,
            actor_id=actor_id,
        )
        self.db.add(evt)
        await self.db.flush()
