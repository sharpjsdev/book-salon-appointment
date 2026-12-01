"""
Vapi Tool Registry & Server-side Tool Executor for SalonAI.
Security rules:
- NEVER accept tenant_id from LLM tool arguments.
- tenant_id is ALWAYS passed from server-side call/assistant resolution.
"""
import difflib
import json
import logging
import re
import uuid
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent import CallEvent
from app.models.appointment import Appointment, AppointmentSource, AppointmentStatus, Customer
from app.models.business import BusinessHours, BusinessProfile
from app.models.staff import Service, Staff, StaffService
from app.models.tenant import Tenant, TenantSettings
from app.services.appointment_engine import AppointmentEngine, BookingError
from app.services.availability_engine import AvailabilityEngine, AvailabilityError

logger = logging.getLogger(__name__)


def get_vapi_tool_definitions(server_url: str, server_secret: str = "") -> list[dict[str, Any]]:
    """Return Vapi 'function' tool definitions pointing to our salon webhook."""
    tools_spec = [
        {
            "name": "get_business_info",
            "description": "Get salon name, address, phone, opening hours, and booking/cancellation policies.",
            "parameters": {
                "type": "object",
                "properties": {},
                "additionalProperties": False,
            },
        },
        {
            "name": "get_services",
            "description": "Get the list of available salon services, prices in INR, categories, and duration in minutes.",
            "parameters": {
                "type": "object",
                "properties": {},
                "additionalProperties": False,
            },
        },
        {
            "name": "get_stylists",
            "description": "Get active salon stylists/therapists/barbers, their specializations, and which services they perform.",
            "parameters": {
                "type": "object",
                "properties": {
                    "service_id": {
                        "type": "string",
                        "description": "Optional service_id UUID or service name to filter stylists who perform this service",
                    },
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "check_availability",
            "description": "Check real-time available appointment slots for a salon service and optional stylist on a date.",
            "parameters": {
                "type": "object",
                "properties": {
                    "service_id": {
                        "type": "string",
                        "description": "Exact service_id UUID returned by get_services",
                    },
                    "staff_id": {
                        "type": "string",
                        "description": "Optional stylist UUID returned by get_stylists",
                    },
                    "date": {
                        "type": "string",
                        "description": "Requested date in YYYY-MM-DD format",
                    },
                },
                "required": ["service_id", "date"],
                "additionalProperties": False,
            },
        },
        {
            "name": "create_appointment",
            "description": "REQUIRED to actually save and confirm a salon appointment in the database. NEVER tell the caller their appointment is booked without calling this tool first and receiving success: true.",
            "parameters": {
                "type": "object",
                "properties": {
                    "service_id": {"type": "string", "description": "Service UUID"},
                    "staff_id": {"type": "string", "description": "Stylist UUID"},
                    "starts_at": {"type": "string", "description": "ISO-8601 start timestamp from check_availability"},
                    "ends_at": {"type": "string", "description": "ISO-8601 end timestamp from check_availability"},
                    "customer_name": {"type": "string", "description": "Client full name"},
                    "customer_phone": {"type": "string", "description": "Client phone number"},
                    "notes": {"type": "string", "description": "Optional styling preference note"},
                },
                "required": ["service_id", "starts_at", "ends_at", "customer_name", "customer_phone"],
                "additionalProperties": False,
            },
        },
        {
            "name": "get_customer_appointments",
            "description": "Look up upcoming salon appointments for a client by their verified phone number.",
            "parameters": {
                "type": "object",
                "properties": {
                    "customer_phone": {"type": "string", "description": "Client phone number"},
                },
                "required": ["customer_phone"],
                "additionalProperties": False,
            },
        },
        {
            "name": "reschedule_appointment",
            "description": "Reschedule an existing salon appointment to a new confirmed slot.",
            "parameters": {
                "type": "object",
                "properties": {
                    "appointment_id": {"type": "string", "description": "Appointment UUID"},
                    "new_starts_at": {"type": "string", "description": "New ISO-8601 start timestamp"},
                    "new_ends_at": {"type": "string", "description": "New ISO-8601 end timestamp"},
                },
                "required": ["appointment_id", "new_starts_at", "new_ends_at"],
                "additionalProperties": False,
            },
        },
        {
            "name": "cancel_appointment",
            "description": "Cancel an existing salon appointment after client confirmation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "appointment_id": {"type": "string", "description": "Appointment UUID"},
                    "reason": {"type": "string", "description": "Optional cancellation reason"},
                },
                "required": ["appointment_id"],
                "additionalProperties": False,
            },
        },
        {
            "name": "verify_phone_number",
            "description": "Parse, accumulate across turns, and validate a spoken 10-digit Indian mobile number (supports 'double 6', 'triple 9', Hindi digits, +91, chunk-by-chunk).",
            "parameters": {
                "type": "object",
                "properties": {
                    "raw_phone": {
                        "type": "string",
                        "description": "Copy the ENTIRE verbatim phone phrase the caller just spoke (every digit and 'double'/'triple' word, e.g. '6 2 6 4 double 5 double 8 double 7'). NEVER truncate to 1 digit.",
                    },
                    "reset": {
                        "type": "boolean",
                        "description": "Set true ONLY if the caller says their previous digits were wrong and wants to start over.",
                    },
                },
                "required": ["raw_phone"],
                "additionalProperties": False,
            },
        },
        {
            "name": "request_human_handoff",
            "description": "Escalate or transfer the call to a human salon manager or front-desk receptionist.",
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": {"type": "string", "description": "Reason for human handoff"},
                    "is_urgent": {"type": "boolean", "description": "True if urgent"},
                },
                "required": ["reason"],
                "additionalProperties": False,
            },
        },
    ]

    server_obj: dict[str, Any] = {"url": server_url}
    if server_secret:
        server_obj["secret"] = server_secret

    return [
        {
            "type": "function",
            "function": spec,
            "server": dict(server_obj),
        }
        for spec in tools_spec
    ]


WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

_DIGIT_WORDS: dict[str, str] = {
    "0": "0", "zero": "0", "oh": "0", "shunya": "0", "शून्य": "0",
    "1": "1", "one": "1", "ek": "1", "एक": "1",
    "2": "2", "two": "2", "do": "2", "दो": "2",
    "3": "3", "three": "3", "teen": "3", "तीन": "3",
    "4": "4", "four": "4", "char": "4", "चार": "4",
    "5": "5", "five": "5", "panch": "5", "paanch": "5", "पांच": "5", "पाँच": "5",
    "6": "6", "six": "6", "chhe": "6", "che": "6", "छह": "6", "छे": "6",
    "7": "7", "seven": "7", "saat": "7", "सात": "7",
    "8": "8", "eight": "8", "aath": "8", "आठ": "8",
    "9": "9", "nine": "9", "nau": "9", "नौ": "9",
}
_DEVANAGARI_TRANS = str.maketrans("०१२३४५६७८९", "0123456789")

_EN_DIGIT_NAMES = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine"}
_HI_DIGIT_NAMES = {"0": "शून्य", "1": "एक", "2": "दो", "3": "तीन", "4": "चार", "5": "पांच", "6": "छह", "7": "सात", "8": "आठ", "9": "नौ"}
_HI_LATIN_LETTERS = {
    "A": "ए", "B": "बी", "C": "सी", "D": "डी", "E": "ई", "F": "एफ", "G": "जी", "H": "एच",
    "I": "आई", "J": "जे", "K": "के", "L": "एल", "M": "एम", "N": "एन", "O": "ओ", "P": "पी",
    "Q": "क्यू", "R": "आर", "S": "एस", "T": "टी", "U": "यू", "V": "वी", "W": "डब्ल्यू",
    "X": "एक्स", "Y": "वाई", "Z": "ज़ेड",
}


_HI_0_99 = [
    "शून्य", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ",
    "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
    "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
    "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
    "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
    "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
    "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
    "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उनासी",
    "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
    "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
]

_EN_ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
]
_EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]


def number_to_hindi_words(n: int) -> str:
    """Convert non-negative integer (Indian numbering) to natural spoken Hindi Devanagari."""
    if n < 0:
        return str(n)
    if n < 100:
        return _HI_0_99[n]
    parts: list[str] = []
    if n >= 100000:
        lakhs, n = divmod(n, 100000)
        parts.append(f"{number_to_hindi_words(lakhs)} लाख")
    if n >= 1000:
        thousands, n = divmod(n, 1000)
        parts.append(f"{number_to_hindi_words(thousands)} हज़ार")
    if n >= 100:
        hundreds, n = divmod(n, 100)
        parts.append(f"{_HI_0_99[hundreds]} सौ")
    if n > 0:
        parts.append(_HI_0_99[n])
    return " ".join(parts)


def number_to_english_words(n: int) -> str:
    """Convert non-negative integer to natural spoken English words."""
    if n < 20:
        return _EN_ONES[n]
    if n < 100:
        tens, rem = divmod(n, 10)
        return f"{_EN_TENS[tens]}-{_EN_ONES[rem]}" if rem else _EN_TENS[tens]
    parts: list[str] = []
    if n >= 100000:
        lakhs, n = divmod(n, 100000)
        parts.append(f"{number_to_english_words(lakhs)} lakh")
    if n >= 1000:
        thousands, n = divmod(n, 1000)
        parts.append(f"{number_to_english_words(thousands)} thousand")
    if n >= 100:
        hundreds, n = divmod(n, 100)
        parts.append(f"{_EN_ONES[hundreds]} hundred")
    if n > 0:
        parts.append(number_to_english_words(n))
    return " ".join(parts)


def duration_to_hindi_words(minutes: int) -> str:
    if minutes == 60:
        return "एक घंटा"
    if minutes == 75:
        return "सवा घंटा"
    if minutes == 90:
        return "डेढ़ घंटा"
    if minutes == 120:
        return "दो घंटे"
    if minutes == 150:
        return "ढाई घंटे"
    if minutes == 180:
        return "तीन घंटे"
    if minutes < 100:
        return f"{_HI_0_99[minutes]} मिनट"
    hrs, rem = divmod(minutes, 60)
    if rem == 0:
        return f"{number_to_hindi_words(hrs)} घंटे"
    return f"{number_to_hindi_words(hrs)} घंटे {number_to_hindi_words(rem)} मिनट"


_HI_WEEKDAYS = ["सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"]
_EN_MONTHS = [
    "", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]
_HI_MONTHS = [
    "", "जनवरी", "फरवरी", "मार्च", "अप्रैल", "मई", "जून",
    "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर",
]
_EN_ORDINALS = {
    1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth", 6: "sixth", 7: "seventh",
    8: "eighth", 9: "ninth", 10: "tenth", 11: "eleventh", 12: "twelfth", 13: "thirteenth",
    14: "fourteenth", 15: "fifteenth", 16: "sixteenth", 17: "seventeenth", 18: "eighteenth",
    19: "nineteenth", 20: "twentieth", 21: "twenty-first", 22: "twenty-second", 23: "twenty-third",
    24: "twenty-fourth", 25: "twenty-fifth", 26: "twenty-sixth", 27: "twenty-seventh",
    28: "twenty-eighth", 29: "twenty-ninth", 30: "thirtieth", 31: "thirty-first",
}


def date_to_spoken_en(d: date) -> str:
    day_word = _EN_ORDINALS.get(d.day, number_to_english_words(d.day))
    return f"{WEEKDAY_NAMES[d.weekday()]}, {day_word} {_EN_MONTHS[d.month]}"


def date_to_spoken_hi(d: date) -> str:
    return f"{_HI_WEEKDAYS[d.weekday()]}, {_HI_0_99[d.day]} {_HI_MONTHS[d.month]}"


def time_to_spoken_en(dt: datetime) -> str:
    hr = dt.hour % 12 or 12
    period = "AM" if dt.hour < 12 else "PM"
    hr_word = number_to_english_words(hr)
    if dt.minute == 0:
        return f"{hr_word} {period}"
    if dt.minute < 10:
        return f"{hr_word} oh {number_to_english_words(dt.minute)} {period}"
    return f"{hr_word} {number_to_english_words(dt.minute)} {period}"


def time_to_spoken_hi(dt: datetime) -> str:
    hr24 = dt.hour
    if hr24 < 12:
        period = "सुबह"
    elif hr24 < 16:
        period = "दोपहर"
    elif hr24 < 20:
        period = "शाम"
    else:
        period = "रात"
    hr = hr24 % 12 or 12
    hr_word = _HI_0_99[hr]
    if dt.minute == 0:
        return f"{period} {hr_word} बजे"
    return f"{period} {hr_word} बजकर {_HI_0_99[dt.minute]} मिनट"


def _format_slot_spoken(slot: dict[str, Any]) -> dict[str, Any]:
    s_dt = datetime.fromisoformat(slot["start"])
    e_dt = datetime.fromisoformat(slot["end"])
    return {
        **slot,
        "spoken_en": f"{time_to_spoken_en(s_dt)} to {time_to_spoken_en(e_dt)}",
        "spoken_hi": f"{time_to_spoken_hi(s_dt)} से {time_to_spoken_hi(e_dt)}",
    }


def _spell_spoken(value: str, lang: str = "en") -> str:
    dmap = _HI_DIGIT_NAMES if lang == "hi" else _EN_DIGIT_NAMES
    out: list[str] = []
    for ch in value.upper():
        if ch in dmap:
            out.append(dmap[ch])
        elif lang == "hi" and ch in _HI_LATIN_LETTERS:
            out.append(_HI_LATIN_LETTERS[ch])
        elif ch.isalnum():
            out.append(ch)
    return " ".join(out)


def normalize_spoken_phone(raw_phone: str) -> dict[str, Any]:
    """Parse spoken Indian mobile numbers including 'double'/'triple', Devanagari numerals, +91/0."""
    text = (raw_phone or "").translate(_DEVANAGARI_TRANS).lower()
    tokens = re.findall(r"[a-z]+|\d+|[\u0900-\u097f]+", text)

    digits_parts: list[str] = []
    repeat = 1
    for tok in tokens:
        if tok in ("double", "डबल"):
            repeat = 2
            continue
        if tok in ("triple", "ट्रिपल"):
            repeat = 3
            continue

        if tok in _DIGIT_WORDS:
            digits_parts.append(_DIGIT_WORDS[tok] * repeat)
            repeat = 1
        elif tok.isdigit():
            if repeat > 1:
                digits_parts.append((tok[0] * repeat) + tok[1:])
                repeat = 1
            else:
                digits_parts.append(tok)
        else:
            repeat = 1

    digits = "".join(digits_parts)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]

    is_valid = len(digits) == 10
    grouped = f"{digits[:5]} {digits[5:]}" if is_valid else digits
    spoken_en = (
        f"{_spell_spoken(digits[:5], 'en')}, {_spell_spoken(digits[5:], 'en')}"
        if is_valid
        else _spell_spoken(digits, "en")
    )
    spoken_hi = (
        f"{_spell_spoken(digits[:5], 'hi')}, {_spell_spoken(digits[5:], 'hi')}"
        if is_valid
        else _spell_spoken(digits, "hi")
    )
    return {
        "valid": is_valid,
        "normalized_phone": digits,
        "grouped_phone": grouped,
        "spoken_words_en": spoken_en,
        "spoken_words_hi": spoken_hi,
        "digit_count": len(digits),
    }


class VapiToolExecutor:
    """Executes Vapi tool calls strictly scoped to a resolved `tenant_id`."""

    def __init__(self, db: AsyncSession, tenant: Tenant, call_session_id: uuid.UUID | None = None):
        self.db = db
        self.tenant = tenant
        self.tenant_id = tenant.id
        self.call_session_id = call_session_id

    async def execute(self, tool_name: str, args: dict[str, Any]) -> str:
        handlers = {
            "get_business_info": self._get_business_info,
            "get_services": self._get_services,
            "get_stylists": self._get_stylists,
            "get_staff_or_doctors": self._get_stylists,
            "check_availability": self._check_availability,
            "create_appointment": self._create_appointment,
            "get_customer_appointments": self._get_customer_appointments,
            "reschedule_appointment": self._reschedule_appointment,
            "cancel_appointment": self._cancel_appointment,
            "verify_phone_number": self._verify_phone_number,
            "request_human_handoff": self._request_human_handoff,
        }
        handler = handlers.get(tool_name)
        if not handler:
            return json.dumps({"success": False, "error": f"Unknown tool: {tool_name}"})

        try:
            result = await handler(args or {})
            return json.dumps(result, default=str)
        except Exception:
            logger.exception("Vapi tool '%s' failed with unexpected error", tool_name)
            return json.dumps({
                "success": False,
                "error": "Unable to complete request right now. Please offer human handoff if this persists.",
            })

    async def _get_business_info(self, _args: dict) -> dict:
        prof_res = await self.db.execute(
            select(BusinessProfile).where(BusinessProfile.tenant_id == self.tenant_id)
        )
        profile = prof_res.scalar_one_or_none()

        hrs_res = await self.db.execute(
            select(BusinessHours)
            .where(BusinessHours.tenant_id == self.tenant_id)
            .order_by(BusinessHours.weekday, BusinessHours.opens_at)
        )
        hours = [
            {
                "day": WEEKDAY_NAMES[h.weekday],
                "is_closed": h.is_closed,
                "opens_at": h.opens_at,
                "closes_at": h.closes_at,
            }
            for h in hrs_res.scalars().all()
        ]

        set_res = await self.db.execute(
            select(TenantSettings).where(TenantSettings.tenant_id == self.tenant_id)
        )
        t_settings = set_res.scalar_one_or_none()
        now_ist = datetime.now(tz=ZoneInfo(self.tenant.timezone))

        return {
            "success": True,
            "current_date_ist": now_ist.date().isoformat(),
            "current_date_spoken_en": date_to_spoken_en(now_ist.date()),
            "current_date_spoken_hi": date_to_spoken_hi(now_ist.date()),
            "current_time_ist": now_ist.strftime("%H:%M"),
            "business_name": profile.display_name if profile else self.tenant.name,
            "business_type": self.tenant.business_type.value if hasattr(self.tenant.business_type, "value") else str(self.tenant.business_type),
            "phone": profile.phone if profile else None,
            "address": profile.address if profile else None,
            "city": profile.city if profile else None,
            "timezone": self.tenant.timezone,
            "hours": hours,
            "booking_rules": t_settings.booking_rules if t_settings else {},
        }

    async def _get_services(self, _args: dict) -> dict:
        res = await self.db.execute(
            select(Service).where(
                Service.tenant_id == self.tenant_id,
                Service.is_active == True,
            )
        )
        services = []
        for s in res.scalars().all():
            price_int = int(round(float(s.price))) if s.price is not None else None
            services.append({
                "service_id": str(s.id),
                "name": s.name,
                "description": s.description,
                "price_inr": float(s.price) if s.price is not None else None,
                "price_spoken_hi": f"{number_to_hindi_words(price_int)} रुपये" if price_int is not None else None,
                "price_spoken_en": f"{number_to_english_words(price_int)} rupees" if price_int is not None else None,
                "duration_minutes": s.duration_minutes,
                "duration_spoken_hi": duration_to_hindi_words(s.duration_minutes),
                "category": s.category.value if hasattr(s.category, "value") else str(s.category),
            })
        return {
            "success": True,
            "services": services,
            "instruction": (
                "Talk like a warm human salon receptionist, NOT a menu reader! "
                "NEVER read out a numbered list or dump all prices & durations at once. "
                "First briefly mention the main service categories or 3-4 popular services in 1-2 natural sentences, "
                "and ask what they're looking for. When quoting a price, ALWAYS use `price_spoken_hi` (in Hindi) "
                "or `price_spoken_en` (in English) verbatim — NEVER read price digits one by one!"
            ),
        }

    async def _get_stylists(self, args: dict) -> dict:
        res = await self.db.execute(
            select(Staff).where(
                Staff.tenant_id == self.tenant_id,
                Staff.is_active == True,
            )
        )
        all_staff = list(res.scalars().all())

        svc_rows = (
            await self.db.execute(
                select(StaffService.staff_id, Service.id, Service.name)
                .join(Service, Service.id == StaffService.service_id)
                .where(
                    StaffService.tenant_id == self.tenant_id,
                    Service.is_active == True,
                )
            )
        ).all()

        staff_services_map: dict[uuid.UUID, list[tuple[uuid.UUID, str]]] = {}
        for st_id, sv_id, sv_name in svc_rows:
            staff_services_map.setdefault(st_id, []).append((sv_id, sv_name))

        filter_service_id = await self._resolve_service_id(args.get("service_id"))
        if filter_service_id:
            matching = [
                s for s in all_staff
                if any(sv_id == filter_service_id for sv_id, _ in staff_services_map.get(s.id, []))
            ]
            if matching:
                all_staff = matching

        staff_list = [
            {
                "staff_id": str(s.id),
                "name": s.name,
                "staff_type": s.staff_type.value if hasattr(s.staff_type, "value") else str(s.staff_type),
                "specialization": s.specialization,
                "services": [sv_name for _, sv_name in staff_services_map.get(s.id, [])],
            }
            for s in all_staff
        ]
        payload: dict[str, Any] = {
            "success": True,
            "stylist_count": len(staff_list),
            "single_stylist": len(staff_list) == 1,
            "stylists": staff_list,
        }
        if len(staff_list) == 1:
            sole_name = staff_list[0]["name"]
            payload["instruction"] = (
                f"This salon has ONLY ONE stylist ({sole_name}) for this. "
                f"Do NOT ask the caller to choose a stylist — tell them directly that appointments are with {sole_name} "
                f"and proceed immediately with slots and booking."
            )
        return payload

    async def _resolve_service_id(self, raw_value: str | None) -> uuid.UUID | None:
        if not raw_value:
            return None
        val = str(raw_value).strip()
        try:
            return uuid.UUID(val)
        except ValueError:
            res = await self.db.execute(
                select(Service).where(
                    Service.tenant_id == self.tenant_id,
                    Service.is_active == True,
                )
            )
            services = list(res.scalars().all())
            val_low = val.lower()
            for s in services:
                if s.name.lower() == val_low or val_low in s.name.lower():
                    return s.id
            best = max(
                services,
                key=lambda s: difflib.SequenceMatcher(None, val_low, s.name.lower()).ratio(),
                default=None,
            )
            if best and difflib.SequenceMatcher(None, val_low, best.name.lower()).ratio() >= 0.55:
                return best.id
            return services[0].id if len(services) == 1 else None

    async def _resolve_staff(self, raw_value: str | None) -> tuple[Staff | None, dict[str, Any] | None]:
        if not raw_value:
            return None, None
        val = str(raw_value).strip()
        res = await self.db.execute(
            select(Staff).where(
                Staff.tenant_id == self.tenant_id,
                Staff.is_active == True,
            )
        )
        all_staff = list(res.scalars().all())
        available_names = [f"{s.name} ({s.specialization or 'Stylist'})" for s in all_staff]

        try:
            staff_uuid = uuid.UUID(val)
            matched = next((s for s in all_staff if s.id == staff_uuid), None)
            if matched:
                return matched, None
            return None, {
                "success": False,
                "code": "STYLIST_NOT_FOUND",
                "error": f"Stylist not found. Available stylists are: {', '.join(available_names)}.",
                "available_stylists": [{"staff_id": str(s.id), "name": s.name, "specialization": s.specialization} for s in all_staff],
            }
        except ValueError:
            pass

        val_clean = val.lower().strip()
        exact_or_sub = [
            s for s in all_staff
            if s.name.lower() == val_clean or val_clean in s.name.lower()
        ]
        if len(exact_or_sub) == 1:
            return exact_or_sub[0], None
        if len(exact_or_sub) > 1:
            names = [s.name for s in exact_or_sub]
            return None, {
                "success": False,
                "code": "AMBIGUOUS_STYLIST",
                "error": f"'{raw_value}' matches multiple stylists: {', '.join(names)}. Politely clarify which stylist they prefer.",
                "matching_stylists": [{"staff_id": str(s.id), "name": s.name, "specialization": s.specialization} for s in exact_or_sub],
            }

        scored: list[tuple[float, Staff]] = []
        val_tokens = val_clean.split()
        for s in all_staff:
            st_clean = s.name.lower().strip()
            st_tokens = st_clean.split()
            full_ratio = difflib.SequenceMatcher(None, val_clean, st_clean).ratio()
            if val_tokens and st_tokens:
                tok_scores = [
                    max(difflib.SequenceMatcher(None, vt, st_tok).ratio() for st_tok in st_tokens)
                    for vt in val_tokens
                ]
                ratio = 0.5 * full_ratio + 0.5 * (sum(tok_scores) / len(tok_scores))
            else:
                ratio = full_ratio
            scored.append((ratio, s))
        scored.sort(key=lambda x: x[0], reverse=True)

        if scored and scored[0][0] >= 0.65:
            if len(scored) > 1 and abs(scored[0][0] - scored[1][0]) < 0.08:
                cands = [scored[0][1].name, scored[1][1].name]
                return None, {
                    "success": False,
                    "code": "AMBIGUOUS_STYLIST",
                    "error": f"Did the caller mean {' or '.join(cands)}? Politely clarify using exact stylist names.",
                    "available_stylists": [{"staff_id": str(s.id), "name": s.name, "specialization": s.specialization} for s in all_staff],
                }
            return scored[0][1], None

        return None, {
            "success": False,
            "code": "STYLIST_NOT_FOUND",
            "error": f"No stylist named '{raw_value}' at this salon. Available stylists: {', '.join(available_names)}.",
            "available_stylists": [{"staff_id": str(s.id), "name": s.name, "specialization": s.specialization} for s in all_staff],
        }

    async def _check_availability(self, args: dict) -> dict:
        service_id = await self._resolve_service_id(args.get("service_id"))
        if not service_id:
            return {"success": False, "error": "Invalid or missing service_id. Call get_services first."}

        staff_obj, staff_err = await self._resolve_staff(args.get("staff_id"))
        if staff_err:
            return staff_err
        if not staff_obj:
            sole_res = await self.db.execute(
                select(Staff).where(Staff.tenant_id == self.tenant_id, Staff.is_active == True)
            )
            active_staff = list(sole_res.scalars().all())
            if len(active_staff) == 1:
                staff_obj = active_staff[0]
        staff_id = staff_obj.id if staff_obj else None

        try:
            req_date = date.fromisoformat(str(args["date"]).strip())
        except (KeyError, ValueError):
            return {"success": False, "error": "Invalid date (expected YYYY-MM-DD)."}

        tz_str = self.tenant.timezone or "Asia/Kolkata"
        today_ist = datetime.now(tz=ZoneInfo(tz_str)).date()
        adjusted_note: str | None = None

        if req_date.year < today_ist.year:
            try:
                adjusted = req_date.replace(year=today_ist.year)
                if adjusted < today_ist:
                    adjusted = req_date.replace(year=today_ist.year + 1)
                adjusted_note = f"Adjusted past date {req_date.isoformat()} to {adjusted.isoformat()}. Today is {today_ist.isoformat()}."
                req_date = adjusted
            except ValueError:
                pass
        elif req_date < today_ist and (today_ist - req_date).days > 14:
            try:
                adjusted = req_date.replace(year=today_ist.year + 1)
                adjusted_note = f"Requested date {req_date.isoformat()} was in the past (today is {today_ist.isoformat()}). Checked {adjusted.isoformat()} instead."
                req_date = adjusted
            except ValueError:
                pass

        engine = AvailabilityEngine(self.db)
        try:
            res = await engine.get_available_slots(
                tenant_id=self.tenant_id,
                service_id=service_id,
                requested_date=req_date,
                staff_id=staff_id,
                timezone_str=tz_str,
            )
            res["today_date_ist"] = today_ist.isoformat()
            res["date_spoken_en"] = date_to_spoken_en(req_date)
            res["date_spoken_hi"] = date_to_spoken_hi(req_date)
            raw_slots = res.get("available_slots") or []
            res["available_slots"] = [_format_slot_spoken(sl) for sl in raw_slots]
            if staff_obj:
                res["stylist_name"] = staff_obj.name
            if adjusted_note:
                res["note"] = adjusted_note
            if res.get("total_slots", 0) > 0:
                res["instruction"] = (
                    "In English Mode, use ONLY `date_spoken_en` and `spoken_en` (NO bare digits, NO Hindi). "
                    "In Hindi Mode, speak ONLY in Hindi using `date_spoken_hi` and `spoken_hi` (offer 2-3 options warmly)."
                )
                if req_date > today_ist + timedelta(days=30):
                    nearest = await self._find_next_available(engine, service_id, staff_id, today_ist - timedelta(days=1))
                    if nearest:
                        res["earliest_available_from_today"] = nearest
                return res

            scan_start = max(req_date, today_ist - timedelta(days=1))
            next_info = await self._find_next_available(engine, service_id, staff_id, scan_start)
            res["message"] = "No slots available on the requested date."
            if next_info:
                res.update(next_info)
            return res
        except AvailabilityError as e:
            scan_start = max(req_date, today_ist - timedelta(days=1))
            next_info = await self._find_next_available(engine, service_id, staff_id, scan_start)
            err_res: dict[str, Any] = {
                "success": False,
                "code": e.code,
                "error": e.message,
                "today_date_ist": today_ist.isoformat(),
            }
            if next_info:
                err_res.update(next_info)
            return err_res

    async def _find_next_available(
        self,
        engine: AvailabilityEngine,
        service_id: uuid.UUID,
        staff_id: uuid.UUID | None,
        from_date: date,
    ) -> dict[str, Any] | None:
        tz_str = self.tenant.timezone or "Asia/Kolkata"
        today_ist = datetime.now(tz=ZoneInfo(tz_str)).date()
        base_date = max(from_date, today_ist - timedelta(days=1))
        for offset in range(1, 15):
            candidate = base_date + timedelta(days=offset)
            try:
                res = await engine.get_available_slots(
                    tenant_id=self.tenant_id,
                    service_id=service_id,
                    requested_date=candidate,
                    staff_id=staff_id,
                    timezone_str=tz_str,
                )
                slots = res.get("available_slots") or []
                if slots:
                    return {
                        "next_available_date": candidate.isoformat(),
                        "next_available_date_spoken_en": date_to_spoken_en(candidate),
                        "next_available_date_spoken_hi": date_to_spoken_hi(candidate),
                        "next_available_day": WEEKDAY_NAMES[candidate.weekday()],
                        "next_available_slots": [_format_slot_spoken(sl) for sl in slots[:4]],
                    }
            except AvailabilityError:
                continue
        return None

    async def _create_appointment(self, args: dict) -> dict:
        service_id = await self._resolve_service_id(args.get("service_id"))
        if not service_id:
            return {"success": False, "error": "Invalid or missing service_id."}

        staff_obj, staff_err = await self._resolve_staff(args.get("staff_id"))
        if staff_err:
            return staff_err
        if not staff_obj:
            sole_res = await self.db.execute(
                select(Staff).where(Staff.tenant_id == self.tenant_id, Staff.is_active == True)
            )
            active_staff = list(sole_res.scalars().all())
            if len(active_staff) == 1:
                staff_obj = active_staff[0]
        staff_id = staff_obj.id if staff_obj else None
        tz_str = self.tenant.timezone or "Asia/Kolkata"
        tz = ZoneInfo(tz_str)

        try:
            starts_at_raw = str(args["starts_at"]).strip()
            starts_at = datetime.fromisoformat(starts_at_raw)
            if starts_at.tzinfo is None:
                starts_at = starts_at.replace(tzinfo=tz)

            svc_res = await self.db.execute(
                select(Service).where(Service.id == service_id, Service.tenant_id == self.tenant_id)
            )
            service = svc_res.scalar_one_or_none()
            if not service:
                return {"success": False, "error": "Service not found."}

            if args.get("ends_at"):
                ends_at = datetime.fromisoformat(str(args["ends_at"]).strip())
                if ends_at.tzinfo is None:
                    ends_at = ends_at.replace(tzinfo=tz)
            else:
                ends_at = starts_at + timedelta(minutes=service.duration_minutes)

            customer_name = str(args["customer_name"]).strip()
            phone_check = normalize_spoken_phone(str(args["customer_phone"]))
            customer_phone = phone_check["normalized_phone"]
            if not customer_name or not customer_phone:
                return {"success": False, "error": "Client name and phone number are required."}
            if not phone_check["valid"]:
                return {
                    "success": False,
                    "code": "INVALID_PHONE",
                    "digit_count": phone_check["digit_count"],
                    "digits_received": customer_phone,
                    "error": f"Received {phone_check['digit_count']} digit(s) ({customer_phone}). Please ask for a valid 10-digit mobile number.",
                }
        except (KeyError, ValueError, TypeError) as exc:
            return {"success": False, "error": f"Missing or invalid booking fields: {exc}"}

        if staff_id is None:
            avail_engine = AvailabilityEngine(self.db)
            try:
                candidates = await avail_engine._resolve_staff(self.tenant_id, service_id, None)
                if candidates:
                    bh_windows = await avail_engine._check_business_hours(
                        self.tenant_id, starts_at.astimezone(tz).date()
                    )
                    for cand in candidates:
                        cand_res = await avail_engine._get_staff_slots(
                            tenant_id=self.tenant_id,
                            staff=cand,
                            service=service,
                            requested_date=starts_at.astimezone(tz).date(),
                            tz=tz,
                            business_hours=bh_windows,
                        )
                        if any(abs((s.start - starts_at).total_seconds()) < 60 for s in cand_res):
                            staff_id = cand.id
                            break
                    if staff_id is None:
                        staff_id = candidates[0].id
            except AvailabilityError:
                pass

        engine = AppointmentEngine(self.db)
        customer = await engine.get_or_create_customer(
            tenant_id=self.tenant_id,
            full_name=customer_name,
            phone=customer_phone,
        )
        try:
            appt = await engine.create_appointment(
                tenant_id=self.tenant_id,
                customer_id=customer.id,
                service_id=service_id,
                staff_id=staff_id,
                starts_at=starts_at,
                ends_at=ends_at,
                source=AppointmentSource.voice,
                notes=args.get("notes"),
                actor_id=str(self.call_session_id) if self.call_session_id else "vapi",
            )
            status_val = appt.status.value if hasattr(appt.status, "value") else str(appt.status)
            s_local = appt.starts_at.astimezone(tz)
            e_local = appt.ends_at.astimezone(tz)
            return {
                "success": True,
                "appointment_id": str(appt.id),
                "booking_reference": appt.booking_reference,
                "booking_reference_spoken_en": _spell_spoken(appt.booking_reference, "en"),
                "booking_reference_spoken_hi": _spell_spoken(appt.booking_reference, "hi"),
                "date_spoken_en": date_to_spoken_en(s_local.date()),
                "date_spoken_hi": date_to_spoken_hi(s_local.date()),
                "slot_spoken_en": f"{time_to_spoken_en(s_local)} to {time_to_spoken_en(e_local)}",
                "slot_spoken_hi": f"{time_to_spoken_hi(s_local)} से {time_to_spoken_hi(e_local)}",
                "status": status_val,
                "starts_at": appt.starts_at.isoformat(),
                "ends_at": appt.ends_at.isoformat(),
                "customer_name": customer.full_name,
                "customer_phone": customer.phone,
                "instruction": (
                    "Confirm warmly in the LOCKED language ONLY. "
                    "In English Mode, read `date_spoken_en`, `slot_spoken_en`, and `booking_reference_spoken_en` verbatim (ZERO Hindi, ZERO digits). "
                    "In Hindi Mode, read `date_spoken_hi`, `slot_spoken_hi`, and `booking_reference_spoken_hi` verbatim (ZERO English sentences)."
                ),
            }
        except BookingError as e:
            return {"success": False, "code": e.code, "error": e.message, "retryable": e.retryable}

    async def _get_customer_appointments(self, args: dict) -> dict:
        phone_info = normalize_spoken_phone(str(args.get("customer_phone") or ""))
        phone = phone_info["normalized_phone"] or (args.get("customer_phone") or "").strip()
        if not phone:
            return {"success": False, "error": "Client phone number is required."}

        cust_res = await self.db.execute(
            select(Customer).where(
                Customer.tenant_id == self.tenant_id,
                Customer.phone == phone,
            )
        )
        customer = cust_res.scalar_one_or_none()
        if not customer:
            return {"success": True, "appointments": []}

        now = datetime.now(tz=ZoneInfo(self.tenant.timezone))
        appt_res = await self.db.execute(
            select(Appointment).where(
                Appointment.tenant_id == self.tenant_id,
                Appointment.customer_id == customer.id,
                Appointment.starts_at >= now,
                Appointment.status.in_([AppointmentStatus.pending, AppointmentStatus.confirmed]),
            ).order_by(Appointment.starts_at)
        )
        appts = [
            {
                "appointment_id": str(a.id),
                "booking_reference": a.booking_reference,
                "service_id": str(a.service_id),
                "staff_id": str(a.staff_id) if a.staff_id else None,
                "starts_at": a.starts_at.isoformat(),
                "ends_at": a.ends_at.isoformat(),
                "status": a.status.value if hasattr(a.status, "value") else str(a.status),
            }
            for a in appt_res.scalars().all()
        ]
        return {"success": True, "customer_name": customer.full_name, "appointments": appts}

    async def _reschedule_appointment(self, args: dict) -> dict:
        try:
            appt_id = uuid.UUID(args["appointment_id"])
            new_starts = datetime.fromisoformat(args["new_starts_at"])
            new_ends = datetime.fromisoformat(args["new_ends_at"])
        except (KeyError, ValueError):
            return {"success": False, "error": "Invalid appointment_id or timestamps."}

        engine = AppointmentEngine(self.db)
        try:
            appt = await engine.reschedule_appointment(
                tenant_id=self.tenant_id,
                appointment_id=appt_id,
                new_starts_at=new_starts,
                new_ends_at=new_ends,
                actor_id=str(self.call_session_id) if self.call_session_id else "vapi",
            )
            return {
                "success": True,
                "appointment_id": str(appt.id),
                "booking_reference": appt.booking_reference,
                "starts_at": appt.starts_at.isoformat(),
                "ends_at": appt.ends_at.isoformat(),
                "status": appt.status.value if hasattr(appt.status, "value") else str(appt.status),
            }
        except BookingError as e:
            return {"success": False, "code": e.code, "error": e.message, "retryable": e.retryable}

    async def _cancel_appointment(self, args: dict) -> dict:
        try:
            appt_id = uuid.UUID(args["appointment_id"])
        except (KeyError, ValueError):
            return {"success": False, "error": "Invalid appointment_id."}

        engine = AppointmentEngine(self.db)
        try:
            appt = await engine.cancel_appointment(
                tenant_id=self.tenant_id,
                appointment_id=appt_id,
                actor_id=str(self.call_session_id) if self.call_session_id else "vapi",
                reason=args.get("reason"),
            )
            return {
                "success": True,
                "appointment_id": str(appt.id),
                "booking_reference": appt.booking_reference,
                "status": appt.status.value if hasattr(appt.status, "value") else str(appt.status),
            }
        except BookingError as e:
            return {"success": False, "code": e.code, "error": e.message}

    async def _get_phone_buffer(self) -> str:
        if not self.call_session_id:
            return ""
        res = await self.db.execute(
            select(CallEvent)
            .where(
                CallEvent.call_session_id == self.call_session_id,
                CallEvent.event_type == "phone_buffer",
            )
            .order_by(desc(CallEvent.created_at))
            .limit(1)
        )
        evt = res.scalar_one_or_none()
        if evt and isinstance(evt.payload, dict):
            return str(evt.payload.get("digits") or "")
        return ""

    async def _save_phone_buffer(self, digits: str) -> None:
        if not self.call_session_id:
            return
        self.db.add(CallEvent(
            tenant_id=self.tenant_id,
            call_session_id=self.call_session_id,
            event_type="phone_buffer",
            payload={"digits": digits},
        ))
        await self.db.flush()

    async def _verify_phone_number(self, args: dict) -> dict:
        raw = str(args.get("raw_phone") or "")
        reset = bool(args.get("reset", False))
        new_info = normalize_spoken_phone(raw)
        new_digits = new_info["normalized_phone"]

        prev_digits = "" if reset else await self._get_phone_buffer()
        if prev_digits and new_digits and len(new_digits) < 10:
            if new_digits.startswith(prev_digits):
                combined = new_digits
            else:
                combined = prev_digits + new_digits
            info = normalize_spoken_phone(combined)
        elif not new_digits and prev_digits:
            info = normalize_spoken_phone(prev_digits)
        else:
            info = new_info

        digits = info["normalized_phone"]
        if info["valid"]:
            await self._save_phone_buffer("")
            return {
                "success": True,
                **info,
                "reply_hi": f"धन्यवाद! आपका नंबर {info['spoken_words_hi']} है, सही है ना?",
                "reply_en": f"Thank you! Your mobile number is {info['spoken_words_en']}, is that correct?",
                "instruction": (
                    f"Valid 10-digit number ({digits}). "
                    "In Hindi Mode, speak `reply_hi` verbatim. In English Mode, speak `reply_en` verbatim. "
                    "CRITICAL: After the caller says yes/confirms, you MUST call `create_appointment` BEFORE saying the appointment is booked!"
                ),
            }

        if info["digit_count"] < 10:
            await self._save_phone_buffer(digits)
            missing = max(0, 10 - info["digit_count"])
            if info["digit_count"] == 0:
                reply_hi = "माफ़ कीजिए, मैं नंबर सुन नहीं पाई। कृपया अपना दस अंकों का मोबाइल नंबर बताइए।"
                reply_en = "Sorry, I couldn't catch any digits. Could you please share your ten-digit mobile number?"
            else:
                reply_hi = (
                    f"मुझे अभी तक {_HI_0_99[info['digit_count']]} अंक मिले हैं: {info['spoken_words_hi']}। "
                    f"कृपया बाकी के {_HI_0_99[missing]} अंक और बता दीजिए।"
                )
                reply_en = (
                    f"So far I heard {number_to_english_words(info['digit_count'])} digits: {info['spoken_words_en']}. "
                    f"Could you please share the remaining {number_to_english_words(missing)} digits?"
                )
            return {
                "success": True,
                **info,
                "missing_digits": missing,
                "reply_hi": reply_hi,
                "reply_en": reply_en,
                "instruction": (
                    f"Collected {info['digit_count']} of 10 digits ({digits or 'none'}). "
                    "In Hindi Mode, speak `reply_hi` verbatim so the caller knows what you heard and how many digits remain. "
                    "In English Mode, speak `reply_en` verbatim."
                ),
            }

        await self._save_phone_buffer("")
        return {
            "success": True,
            **info,
            "missing_digits": 0,
            "reply_hi": (
                f"मुझे {_HI_0_99[min(99, info['digit_count'])]} अंक मिले हैं, जो दस से ज़्यादा हैं। "
                "कृपया अपना दस अंकों का मोबाइल नंबर एक बार फिर धीरे से बता दीजिए।"
            ),
            "reply_en": (
                f"I heard {number_to_english_words(info['digit_count'])} digits, which is more than ten. "
                "Could you please repeat your ten-digit mobile number slowly?"
            ),
            "instruction": (
                "Extracted more than 10 digits; buffer cleared. "
                "Speak `reply_hi` in Hindi Mode or `reply_en` in English Mode."
            ),
        }

    async def _request_human_handoff(self, args: dict) -> dict:
        return {
            "success": True,
            "handoff_requested": True,
            "is_urgent": bool(args.get("is_urgent", False)),
            "reason": args.get("reason", "Caller requested human receptionist"),
            "message": "Human handoff logged. Inform the caller politely that our salon coordinator will assist them shortly.",
        }
