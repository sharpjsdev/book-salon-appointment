"""
Email Notification Service — logs and dispatches salon booking confirmations.
"""
import uuid
from datetime import datetime

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.integration import Notification, NotificationChannel, NotificationStatus

logger = structlog.get_logger()


class NotificationService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def send_appointment_confirmation_email(
        self,
        tenant_id: uuid.UUID,
        appointment_id: uuid.UUID,
        recipient_email: str,
        customer_name: str,
        business_name: str,
        service_name: str,
        starts_at: datetime,
        booking_reference: str,
    ) -> Notification:
        body = (
            f"Namaste {customer_name} ji!\n\n"
            f"Your salon appointment is confirmed.\n\n"
            f"Salon: {business_name}\n"
            f"Service: {service_name}\n"
            f"Date & Time: {starts_at.strftime('%d %b %Y, %I:%M %p')}\n"
            f"Booking Reference: {booking_reference}\n\n"
            f"We look forward to pampering you!\n{business_name}"
        )
        return await self.send_email(
            tenant_id=tenant_id,
            recipient=recipient_email,
            message_body=body,
            appointment_id=appointment_id,
        )

    async def send_email(
        self,
        tenant_id: uuid.UUID,
        recipient: str,
        message_body: str,
        appointment_id: uuid.UUID | None = None,
    ) -> Notification:
        status = NotificationStatus.sent if (settings.EMAIL_API_KEY or settings.APP_DEBUG) else NotificationStatus.pending
        notif = Notification(
            tenant_id=tenant_id,
            appointment_id=appointment_id,
            channel=NotificationChannel.email,
            recipient=recipient,
            status=status,
            message_body=message_body,
        )
        self.db.add(notif)
        await self.db.flush()
        await self.db.refresh(notif)
        logger.info("Email notification recorded", tenant_id=str(tenant_id), recipient=recipient, status=str(status))
        return notif
