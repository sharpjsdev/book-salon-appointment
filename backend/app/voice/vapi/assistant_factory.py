"""
Vapi Assistant Factory — builds salon-specific assistant payloads and syncs with Vapi.
"""
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.agent import Agent, AgentStatus, AgentVersion
from app.models.business import BusinessProfile
from app.models.staff import Service, Staff
from app.models.tenant import Tenant
from app.voice.prompts.salon_hi import build_salon_first_message, build_salon_prompt
from app.voice.vapi.client import VapiAPIError, VapiClient
from app.voice.vapi.tool_registry import get_vapi_tool_definitions

logger = logging.getLogger(__name__)

KNOWN_VOICE_GENDERS: dict[str, str] = {
    "hi-IN-AaravNeural": "male",
    "hi-IN-ArjunNeural": "male",
    "hi-IN-MadhurNeural": "male",
    "hi-IN-KunalNeural": "male",
    "hi-IN-RehaanNeural": "male",
    "en-IN-PrabhatNeural": "male",
    "hi-IN-AnanyaNeural": "female",
    "hi-IN-KavyaNeural": "female",
    "hi-IN-SwaraNeural": "female",
    "en-IN-NeerjaNeural": "female",
    "pNInz6obpgDQGcFmaJgB": "male",
    "ErXwobaYiN019PkySvjV": "male",
    "TxGEqnHWrfWFTfGW9XjX": "male",
    "yoZ06aMxZJJ28mfd3POQ": "male",
    "VR6AewLTigWG4xSOukaG": "male",
    "IKne3meq5aSn9XLyUdCD": "male",
    "onwK4e9ZLuTAKqWW03F9": "male",
    "bIHbv24MWmeRgasZH58o": "male",
    "nPczCjzI2devNBz1zQrb": "male",
    "21m00Tcm4TlvDq8ikWAM": "female",
    "XrExE9yKIg1WjnnlVkGX": "female",
    "EXAVITQu4vr4xnSDxMaL": "female",
    "MF3mGyEYCl7XYWbV9V6O": "female",
    "AZnzlk1XvdvUeBnXmlld": "female",
    "ThT5KcBeYPX3keUQqHPh": "female",
    "XB0fDUnXU5powFXDhCwa": "female",
    "cgSgspJ2msm6clMCkdW9": "female",
}


def resolve_voice_gender(voice_id: str, configured_gender: str | None = None) -> str:
    if configured_gender and configured_gender.lower() in ("male", "female", "neutral"):
        return configured_gender.lower()
    if voice_id in KNOWN_VOICE_GENDERS:
        return KNOWN_VOICE_GENDERS[voice_id]
    return "neutral"


def build_voice_payload(voice_provider: str, voice_id: str) -> dict[str, Any]:
    prov = (voice_provider or "azure").strip().lower()
    if prov == "azure":
        return {
            "provider": "azure",
            "voiceId": voice_id,
            "cachingEnabled": True,
            "chunkPlan": {
                "enabled": True,
                "minCharacters": 15,
                "punctuationBoundaries": ["।", ".", "?", "!", ","],
            },
        }
    if prov == "11labs":
        return {"provider": "11labs", "voiceId": voice_id, "model": settings.VAPI_VOICE_MODEL}
    return {"provider": prov, "voiceId": voice_id}


class AssistantFactory:
    """Builds and publishes Vapi assistant configurations per salon tenant."""

    def __init__(self, db: AsyncSession, vapi_client: VapiClient | None = None):
        self.db = db
        self.vapi = vapi_client or VapiClient()

    async def build_assistant_config(
        self,
        tenant: Tenant,
        agent: Agent,
        overrides: dict[str, Any] | None = None,
        voice_id: str | None = None,
        voice_gender: str | None = None,
        voice_provider: str | None = None,
    ) -> dict[str, Any]:
        prof_res = await self.db.execute(
            select(BusinessProfile).where(BusinessProfile.tenant_id == tenant.id)
        )
        profile = prof_res.scalar_one_or_none()
        business_name = profile.display_name if profile else tenant.name
        business_city = profile.city if profile and profile.city else ""
        business_address = profile.address if profile and profile.address else ""
        salon_contact = profile.phone if profile and profile.phone else ""

        staff_res = await self.db.execute(
            select(Staff).where(Staff.tenant_id == tenant.id, Staff.is_active == True)
        )
        active_staff = list(staff_res.scalars().all())
        stylists_snapshot = [
            {"name": s.name, "specialization": s.specialization or ""}
            for s in active_staff
        ]

        svc_res = await self.db.execute(
            select(Service).where(Service.tenant_id == tenant.id, Service.is_active == True)
        )
        active_services = list(svc_res.scalars().all())
        services_snapshot = [
            {
                "name": sv.name,
                "price": float(sv.price) if sv.price is not None else None,
                "duration_minutes": sv.duration_minutes,
                "category": sv.category.value if hasattr(sv.category, "value") else str(sv.category),
            }
            for sv in active_services
        ]

        keyterms: list[str] = [
            "Hindi", "English", "salon", "haircut", "facial", "keratin", "bridal", "appointment",
        ]
        for tok in (business_name.split() + [w for d in active_staff for w in d.name.split()]):
            clean_tok = tok.strip(".,-()").strip()
            if len(clean_tok) >= 3 and clean_tok not in keyterms:
                keyterms.append(clean_tok)
            if len(keyterms) >= 18:
                break

        effective_voice_id = (voice_id or settings.VAPI_VOICE_ID).strip()
        if voice_provider:
            effective_provider = voice_provider.strip().lower()
        elif effective_voice_id.startswith(("hi-IN-", "en-IN-")):
            effective_provider = "azure"
        else:
            effective_provider = settings.VAPI_VOICE_PROVIDER

        effective_gender = resolve_voice_gender(
            effective_voice_id,
            voice_gender if voice_gender and voice_gender != "auto" else settings.VAPI_VOICE_GENDER,
        )

        system_prompt = build_salon_prompt(
            business_name=business_name,
            business_city=business_city,
            business_address=business_address,
            salon_contact=salon_contact,
            timezone_str=tenant.timezone,
            voice_gender=effective_gender,
            language=agent.language,
            stylists=stylists_snapshot,
            services=services_snapshot,
        )
        first_message = build_salon_first_message(
            business_name,
            language=agent.language,
            voice_gender=effective_gender,
        )
        webhook_url = f"{settings.BACKEND_URL.rstrip('/')}/api/v1/voice/vapi/webhook"

        end_call_message = (
            f"Thank you for calling {business_name}. Have a great rest of your day."
            if agent.language == "en"
            else f"{business_name} में कॉल करने के लिए धन्यवाद! आपका दिन शुभ रहे।"
        )

        config: dict[str, Any] = {
            "name": f"{business_name} - {agent.name}"[:40],
            "firstMessage": first_message,
            "silenceTimeoutSeconds": 25,
            "endCallMessage": end_call_message,
            "endCallPhrases": [
                "आपका दिन शुभ रहे",
                "आपका दिन शुभ हो",
                "have a great rest of your day",
                "have a lovely day",
                "take care",
            ],
            "backgroundSound": "off",
            "transcriber": {
                "provider": "deepgram",
                "model": "nova-3",
                "language": "multi",
                "endpointing": 250,
                "confidenceThreshold": 0.3,
                "feedbackFilterEnabled": False,
                "keyterm": keyterms,
            },
            "startSpeakingPlan": {
                "waitSeconds": 0.15,
                "transcriptionEndpointingPlan": {
                    "onPunctuationSeconds": 0.1,
                    "onNoPunctuationSeconds": 0.55,
                    "onNumberSeconds": 0.85,
                },
            },
            "stopSpeakingPlan": {
                "numWords": 0,
                "voiceSeconds": 0.15,
                "backoffSeconds": 0.15,
            },
            "model": {
                "provider": "openai",
                "model": "gpt-4o-mini",
                "temperature": 0.4,
                "messages": [{"role": "system", "content": system_prompt}],
                "tools": get_vapi_tool_definitions(
                    webhook_url,
                    server_secret=settings.VAPI_WEBHOOK_SECRET,
                ),
            },
            "voice": build_voice_payload(effective_provider, effective_voice_id),
            "server": {
                "url": webhook_url,
                **({"secret": settings.VAPI_WEBHOOK_SECRET} if settings.VAPI_WEBHOOK_SECRET else {}),
            },
            "serverUrl": webhook_url,
            "serverMessages": [
                "tool-calls",
                "status-update",
                "transcript",
                "end-of-call-report",
            ],
            "metadata": {
                "tenant_id": str(tenant.id),
                "agent_id": str(agent.id),
                "voice_gender": effective_gender,
                "voice_provider": effective_provider,
            },
        }
        if settings.VAPI_WEBHOOK_SECRET:
            config["serverUrlSecret"] = settings.VAPI_WEBHOOK_SECRET

        if overrides:
            config.update(overrides)

        return config

    async def publish_agent(
        self,
        tenant: Tenant,
        agent: Agent,
        sync_remote: bool = True,
        voice_id: str | None = None,
        voice_gender: str | None = None,
        voice_provider: str | None = None,
    ) -> AgentVersion:
        ver_res = await self.db.execute(
            select(AgentVersion)
            .where(AgentVersion.agent_id == agent.id)
            .order_by(AgentVersion.version.desc())
        )
        latest = ver_res.scalars().first()
        next_ver = (latest.version + 1) if latest else 1

        prev_cfg = (latest.configuration or {}) if latest else {}
        effective_voice_id = voice_id or (prev_cfg.get("voice") or {}).get("voiceId")
        effective_provider = voice_provider or (prev_cfg.get("voice") or {}).get("provider")
        effective_gender = voice_gender or (prev_cfg.get("metadata") or {}).get("voice_gender")

        config = await self.build_assistant_config(
            tenant,
            agent,
            voice_id=effective_voice_id,
            voice_gender=effective_gender,
            voice_provider=effective_provider,
        )

        if sync_remote and settings.VAPI_PRIVATE_API_KEY:
            if agent.provider_assistant_id:
                try:
                    await self.vapi.update_assistant(agent.provider_assistant_id, config)
                except VapiAPIError as e:
                    if e.status_code == 404:
                        logger.warning(
                            "Remote Vapi assistant %s returned 404; recreating assistant.",
                            agent.provider_assistant_id,
                        )
                        remote = await self.vapi.create_assistant(config)
                        agent.provider_assistant_id = remote.get("id")
                    else:
                        raise
            else:
                remote = await self.vapi.create_assistant(config)
                agent.provider_assistant_id = remote.get("id")

        version = AgentVersion(
            agent_id=agent.id,
            version=next_ver,
            configuration=config,
            published_at=datetime.now(tz=timezone.utc),
        )
        self.db.add(version)
        agent.status = AgentStatus.active
        await self.db.flush()
        await self.db.refresh(version)
        return version
