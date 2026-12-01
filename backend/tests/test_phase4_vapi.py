"""
Vapi Salon Integration unit tests.
Tests salon Hindi/English prompts, tool schemas, phone normalization, and assistant factory.
"""
import pytest
from app.voice.prompts.salon_hi import build_salon_first_message, build_salon_prompt
from app.voice.vapi.tool_registry import get_vapi_tool_definitions


def test_salon_prompt_contains_guardrails():
    prompt = build_salon_prompt("Aura Luxe Unisex Salon", "Bengaluru", "100 Feet Road, Indiranagar")
    assert "Aura Luxe Unisex Salon" in prompt
    assert "NEVER give medical, dermatological" in prompt
    assert "check_availability" in prompt
    assert "create_appointment" in prompt
    assert "get_stylists" in prompt


def test_salon_first_message_hindi_and_english():
    hi = build_salon_first_message("Aura Luxe Salon", "hi")
    en = build_salon_first_message("Aura Luxe Salon", "en")
    assert "नमस्ते" in hi
    assert "Aura Luxe Salon" in hi
    assert "हिंदी" in hi and "English" in hi
    assert "Hello" in en


def test_vapi_tool_definitions_complete():
    tools = get_vapi_tool_definitions("https://example.com/api/v1/voice/vapi/webhook", server_secret="sec123")
    names = {t["function"]["name"] for t in tools}
    expected = {
        "get_business_info",
        "get_services",
        "get_stylists",
        "check_availability",
        "create_appointment",
        "get_customer_appointments",
        "reschedule_appointment",
        "cancel_appointment",
        "verify_phone_number",
        "request_human_handoff",
    }
    assert names == expected
    for t in tools:
        assert t["server"]["url"] == "https://example.com/api/v1/voice/vapi/webhook"
        assert t["server"]["secret"] == "sec123"
        props = t["function"]["parameters"].get("properties", {})
        assert "tenant_id" not in props


def test_dynamic_voice_gender_prompts():
    male_prompt = build_salon_prompt("The Velvet Scissors", voice_gender="male")
    female_prompt = build_salon_prompt("Noor Bridal Studio", voice_gender="female")
    assert "MALE voice" in male_prompt
    assert "कर सकता हूँ" in male_prompt
    assert "FEMALE voice" in female_prompt
    assert "कर सकती हूँ" in female_prompt


@pytest.mark.asyncio
async def test_azure_indian_voice_payload():
    from app.voice.vapi.assistant_factory import build_voice_payload, resolve_voice_gender
    v_az = build_voice_payload("azure", "hi-IN-AnanyaNeural")
    assert v_az["provider"] == "azure"
    assert v_az["voiceId"] == "hi-IN-AnanyaNeural"
    assert v_az["cachingEnabled"] is True
    assert v_az["chunkPlan"]["enabled"] is True
    assert resolve_voice_gender("hi-IN-AnanyaNeural") == "female"
    assert resolve_voice_gender("hi-IN-AaravNeural") == "male"


@pytest.mark.asyncio
async def test_publish_agent_recreates_on_vapi_404():
    import uuid
    from unittest.mock import AsyncMock, MagicMock
    from app.models.agent import Agent, AgentStatus
    from app.models.tenant import BusinessType, Tenant
    from app.voice.vapi.assistant_factory import AssistantFactory
    from app.voice.vapi.client import VapiAPIError

    tenant = Tenant(id=uuid.uuid4(), name="Aura Luxe", slug="aura-luxe", business_type=BusinessType.salon, timezone="Asia/Kolkata")
    agent = Agent(id=uuid.uuid4(), tenant_id=tenant.id, name="Concierge", language="hi", provider_assistant_id="old-id", status=AgentStatus.active)

    def make_res(scalar=None, scalars_list=None):
        r = MagicMock()
        r.scalar_one_or_none.return_value = scalar
        sc = MagicMock()
        sc.first.return_value = None
        sc.all.return_value = scalars_list or []
        r.scalars.return_value = sc
        return r

    db = AsyncMock()
    db.execute.side_effect = [
        make_res(),
        make_res(scalar=None),
        make_res(scalars_list=[]),
        make_res(scalars_list=[]),
    ]

    vapi = AsyncMock()
    vapi.update_assistant.side_effect = VapiAPIError(404, '{"message":"Assistant not found."}')
    vapi.create_assistant.return_value = {"id": "new-vapi-id"}

    factory = AssistantFactory(db, vapi_client=vapi)
    ver = await factory.publish_agent(tenant, agent, sync_remote=True)
    assert agent.provider_assistant_id == "new-vapi-id"
    assert ver.version == 1
    vapi.create_assistant.assert_awaited_once()


def test_single_stylist_prompt_skips_stylist_choice():
    prompt = build_salon_prompt(
        "Solo Cuts Studio",
        stylists=[{"name": "Rohan Kapoor", "specialization": "Hair Stylist"}],
        services=[{"name": "Haircut", "price": 500}],
    )
    assert "SINGLE-STYLIST SALON RULE" in prompt
    assert "Rohan Kapoor" in prompt
    assert "HINDI MODE LOCK" in prompt
    assert "ENGLISH MODE LOCK (100% PURE ENGLISH ONLY" in prompt


def test_normalize_spoken_phone_variants():
    from app.voice.vapi.tool_registry import _spell_spoken, normalize_spoken_phone

    r1 = normalize_spoken_phone("Double 6 double 9 double 8 double 5 double 2")
    assert r1["valid"] is True and r1["normalized_phone"] == "6699885522"
    assert r1["spoken_words_en"] == "six six nine nine eight, eight five five two two"
    assert r1["spoken_words_hi"] == "छह छह नौ नौ आठ, आठ पांच पांच दो दो"
    assert _spell_spoken("SLN12", "en") == "S L N one two"
    assert _spell_spoken("SLN12", "hi") == "एस एल एन एक दो"

    r2 = normalize_spoken_phone("+91 98765-43210")
    assert r2["valid"] is True and r2["normalized_phone"] == "9876543210"


@pytest.mark.asyncio
async def test_webhook_handler_executes_tool_with_tool_call_list():
    import json
    import uuid
    from unittest.mock import AsyncMock, MagicMock
    from app.models.agent import Agent, AgentStatus
    from app.models.staff import Service, ServiceCategory
    from app.models.tenant import BusinessType, Tenant
    from app.voice.vapi.webhook_handler import VapiWebhookHandler

    tenant = Tenant(
        id=uuid.uuid4(),
        name="Aura Luxe",
        slug="aura-luxe",
        business_type=BusinessType.salon,
        timezone="Asia/Kolkata",
    )
    agent = Agent(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        name="Concierge",
        language="hi",
        provider_assistant_id="asst_test_123",
        status=AgentStatus.active,
    )
    svc = Service(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        name="Signature Haircut",
        description="Precision cut",
        price=799.0,
        duration_minutes=45,
        buffer_minutes=5,
        category=ServiceCategory.hair,
        is_active=True,
    )

    def make_res(scalar=None, scalars_list=None):
        r = MagicMock()
        r.scalar_one_or_none.return_value = scalar
        sc = MagicMock()
        sc.all.return_value = scalars_list or []
        r.scalars.return_value = sc
        return r

    db = AsyncMock()
    db.add = MagicMock()
    db.execute.side_effect = [
        make_res(scalar=None),   # dedup check
        make_res(scalar=agent),  # agent lookup by assistantId
        make_res(scalar=tenant), # tenant lookup
        make_res(scalar=None),   # existing call session lookup
        make_res(scalars_list=[svc]),  # get_services query
    ]

    handler = VapiWebhookHandler(db)
    res = await handler.handle({
        "message": {
            "type": "tool-calls",
            "timestamp": 1796000009999,
            "call": {"id": "call_unit_1", "assistantId": "asst_test_123", "type": "webCall"},
            "toolWithToolCallList": [
                {"toolCall": {"id": "tc_1", "function": {"name": "get_services", "arguments": "{}"}}}
            ],
        }
    })
    assert "results" in res
    assert res["results"][0]["toolCallId"] == "tc_1"
    parsed = json.loads(res["results"][0]["result"])
    assert parsed["success"] is True
    assert parsed["services"][0]["name"] == "Signature Haircut"
    assert parsed["services"][0]["price_inr"] == 799.0
    assert parsed["services"][0]["price_spoken_hi"] == "सात सौ निन्यानवे रुपये"
    assert parsed["services"][0]["price_spoken_en"] == "seven hundred ninety-nine rupees"


def test_number_to_hindi_and_english_words():
    from app.voice.vapi.tool_registry import (
        duration_to_hindi_words,
        number_to_english_words,
        number_to_hindi_words,
    )

    assert number_to_hindi_words(120) == "एक सौ बीस"
    assert number_to_hindi_words(899) == "आठ सौ निन्यानवे"
    assert number_to_hindi_words(2999) == "दो हज़ार नौ सौ निन्यानवे"
    assert number_to_hindi_words(14999) == "चौदह हज़ार नौ सौ निन्यानवे"
    assert number_to_english_words(14999) == "fourteen thousand nine hundred ninety-nine"
    assert duration_to_hindi_words(45) == "पैंतालीस मिनट"
    assert duration_to_hindi_words(75) == "सवा घंटा"
    assert duration_to_hindi_words(150) == "ढाई घंटे"


def test_spoken_date_and_time_formatters():
    from datetime import date, datetime
    from zoneinfo import ZoneInfo
    from app.voice.vapi.tool_registry import (
        date_to_spoken_en,
        date_to_spoken_hi,
        time_to_spoken_en,
        time_to_spoken_hi,
    )

    d = date(2026, 12, 2)
    assert date_to_spoken_en(d) == "Wednesday, second December"
    assert date_to_spoken_hi(d) == "बुधवार, दो दिसंबर"

    tz = ZoneInfo("Asia/Kolkata")
    dt = datetime(2026, 12, 2, 18, 45, tzinfo=tz)
    assert time_to_spoken_en(dt) == "six forty-five PM"
    assert time_to_spoken_hi(dt) == "शाम छह बजकर पैंतालीस मिनट"


@pytest.mark.asyncio
async def test_verify_phone_number_accumulates_chunks_across_turns():
    import json
    import uuid
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from app.models.tenant import BusinessType, Tenant
    from app.voice.vapi.tool_registry import VapiToolExecutor

    tenant = Tenant(
        id=uuid.uuid4(),
        name="Aura Luxe",
        slug="aura-luxe",
        business_type=BusinessType.salon,
        timezone="Asia/Kolkata",
    )
    call_id = uuid.uuid4()

    def make_res(scalar=None):
        r = MagicMock()
        r.scalar_one_or_none.return_value = scalar
        return r

    db = AsyncMock()
    db.add = MagicMock()
    db.execute.side_effect = [
        make_res(scalar=None),  # turn 1: no previous buffer
        make_res(scalar=SimpleNamespace(payload={"digits": "626480"})),  # turn 2: previous 6 digits
    ]

    executor = VapiToolExecutor(db, tenant, call_session_id=call_id)
    r1 = json.loads(await executor.execute("verify_phone_number", {"raw_phone": "6 2 6 4 8 0"}))
    assert r1["valid"] is False
    assert r1["digit_count"] == 6
    assert r1["missing_digits"] == 4
    assert "छह" in r1["reply_hi"]
    assert "चार" in r1["reply_hi"]

    r2 = json.loads(await executor.execute("verify_phone_number", {"raw_phone": "double 8 double 7"}))
    assert r2["valid"] is True
    assert r2["normalized_phone"] == "6264808877"
    assert "सही है ना" in r2["reply_hi"]
