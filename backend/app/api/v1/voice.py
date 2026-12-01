"""
Voice & Call History routes.
"""
import hmac
import logging
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import APIResponse
from app.models.agent import Agent, CallSession, CallStatus, CallTranscript
from app.tenancy.context import CurrentTenant
from app.voice.vapi.webhook_handler import VapiWebhookHandler

router = APIRouter(tags=["voice"])


class BrowserSessionRequest(BaseModel):
    agent_id: uuid.UUID


class CallSessionOut(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    agent_id: uuid.UUID | None
    provider_call_id: str | None
    customer_phone: str | None
    direction: str
    status: str
    started_at: datetime | None
    ended_at: datetime | None
    model_config = {"from_attributes": True}


@router.post("/voice/vapi/webhook")
async def vapi_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    if settings.VAPI_WEBHOOK_SECRET:
        provided = request.headers.get("x-vapi-secret", "")
        if not hmac.compare_digest(provided, settings.VAPI_WEBHOOK_SECRET):
            logging.getLogger(__name__).warning(
                "Vapi webhook 401: missing or mismatched x-vapi-secret header (len=%d)", len(provided)
            )
            raise HTTPException(status_code=401, detail="Invalid webhook secret")

    payload: dict[str, Any] = await request.json()
    handler = VapiWebhookHandler(db)
    return await handler.handle(payload)


@router.post("/voice/browser/session", response_model=APIResponse)
async def create_browser_call_session(
    body: BrowserSessionRequest,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Agent).where(Agent.id == body.agent_id, Agent.tenant_id == ctx.tenant_id)
    )
    agent = res.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    if not settings.VAPI_PUBLIC_KEY:
        return APIResponse.fail("VAPI_PUBLIC_KEY_MISSING", "Browser calling is not configured yet")

    return APIResponse.ok({
        "public_key": settings.VAPI_PUBLIC_KEY,
        "assistant_id": agent.provider_assistant_id,
        "agent_id": str(agent.id),
        "tenant_id": str(ctx.tenant_id),
    })


@router.get("/calls", response_model=APIResponse[list[CallSessionOut]])
async def list_calls(ctx: CurrentTenant, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(CallSession)
        .where(CallSession.tenant_id == ctx.tenant_id)
        .order_by(CallSession.created_at.desc())
    )
    return APIResponse.ok([CallSessionOut.model_validate(c) for c in res.scalars().all()])


@router.get("/calls/{call_id}", response_model=APIResponse)
async def get_call_detail(
    call_id: uuid.UUID,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(CallSession).where(
            CallSession.id == call_id, CallSession.tenant_id == ctx.tenant_id
        )
    )
    session = res.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Call not found")

    tr_res = await db.execute(
        select(CallTranscript).where(CallTranscript.call_session_id == session.id)
    )
    tr = tr_res.scalar_one_or_none()

    return APIResponse.ok({
        "call": CallSessionOut.model_validate(session),
        "transcript": tr.transcript if tr else None,
        "recording_url": tr.recording_url if tr else None,
    })


@router.post("/calls/{call_id}/handoff", response_model=APIResponse[CallSessionOut])
async def handoff_call(
    call_id: uuid.UUID,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(CallSession).where(
            CallSession.id == call_id, CallSession.tenant_id == ctx.tenant_id
        )
    )
    session = res.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Call not found")
    session.status = CallStatus.transferred
    await db.flush()
    await db.refresh(session)
    return APIResponse.ok(CallSessionOut.model_validate(session), "Call marked for human handoff")
