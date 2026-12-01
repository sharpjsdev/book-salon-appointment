"""
Staff / Stylist & Salon Service models.
"""
import uuid
from datetime import datetime
from enum import Enum as PyEnum

from sqlalchemy import (
    Boolean, DateTime, Enum, ForeignKey, Integer, Numeric, String, Text
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import BaseModel


class StaffType(str, PyEnum):
    stylist = "stylist"
    therapist = "therapist"
    makeup_artist = "makeup_artist"
    barber = "barber"
    assistant = "assistant"


class ServiceCategory(str, PyEnum):
    hair = "hair"
    skin = "skin"
    nails = "nails"
    makeup = "makeup"
    spa = "spa"
    grooming = "grooming"
    bridal = "bridal"
    beard = "beard"


class Service(BaseModel):
    __tablename__ = "services"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=45)
    buffer_minutes: Mapped[int] = mapped_column(Integer, default=5)
    category: Mapped[ServiceCategory] = mapped_column(
        Enum(ServiceCategory, native_enum=False), default=ServiceCategory.hair
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    staff_services: Mapped[list["StaffService"]] = relationship(back_populates="service")


class Staff(BaseModel):
    __tablename__ = "staff"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(255))
    staff_type: Mapped[StaffType] = mapped_column(
        Enum(StaffType, native_enum=False), nullable=False, default=StaffType.stylist
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    specialization: Mapped[str | None] = mapped_column(String(255))
    bio: Mapped[str | None] = mapped_column(String(500))

    staff_services: Mapped[list["StaffService"]] = relationship(back_populates="staff")
    schedules: Mapped[list["StaffSchedule"]] = relationship(back_populates="staff")
    breaks: Mapped[list["StaffBreak"]] = relationship(back_populates="staff")
    leaves: Mapped[list["StaffLeave"]] = relationship(back_populates="staff")


class StaffService(BaseModel):
    __tablename__ = "staff_services"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    staff_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("staff.id", ondelete="CASCADE"), nullable=False
    )
    service_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("services.id", ondelete="CASCADE"), nullable=False
    )

    staff: Mapped["Staff"] = relationship(back_populates="staff_services")
    service: Mapped["Service"] = relationship(back_populates="staff_services")


class StaffSchedule(BaseModel):
    __tablename__ = "staff_schedules"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    staff_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("staff.id", ondelete="CASCADE"), nullable=False
    )
    weekday: Mapped[int] = mapped_column(Integer, nullable=False)
    start_time: Mapped[str] = mapped_column(String(5), nullable=False)
    end_time: Mapped[str] = mapped_column(String(5), nullable=False)

    staff: Mapped["Staff"] = relationship(back_populates="schedules")


class StaffBreak(BaseModel):
    __tablename__ = "staff_breaks"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    staff_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("staff.id", ondelete="CASCADE"), nullable=False
    )
    weekday: Mapped[int] = mapped_column(Integer, nullable=False)
    start_time: Mapped[str] = mapped_column(String(5), nullable=False)
    end_time: Mapped[str] = mapped_column(String(5), nullable=False)

    staff: Mapped["Staff"] = relationship(back_populates="breaks")


class StaffLeave(BaseModel):
    __tablename__ = "staff_leaves"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    staff_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("staff.id", ondelete="CASCADE"), nullable=False
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(255))

    staff: Mapped["Staff"] = relationship(back_populates="leaves")
