"""
Seed script: creates Superadmin + 3 realistic Indian salons/spas with stylists,
services, schedules, breaks, AI voice agents, and sample appointments.

Run: python -m app.scripts.seed_salons
"""
import asyncio
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models import (
    Agent, AgentStatus, Appointment, AppointmentSource, AppointmentStatus,
    BusinessHours, BusinessProfile, BusinessType, CallDirection, CallSession,
    CallStatus, CallTranscript, Customer, MemberRole, MemberStatus, Service,
    ServiceCategory, Staff, StaffBreak, StaffSchedule, StaffService, StaffType,
    Tenant, TenantMembership, TenantSettings, TenantStatus, User,
)


SALONS_DATA = [
    {
        "slug": "aura-luxe-salon",
        "name": "Aura Luxe Unisex Salon & Studio",
        "business_type": BusinessType.salon,
        "plan": "studio",
        "owner_name": "Kavita Deshmukh",
        "owner_email": "owner@auraluxe.in",
        "city": "Bengaluru",
        "address": "748, 100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru, Karnataka 560038",
        "phone": "+918041234567",
        "email": "concierge@auraluxe.in",
        "description": "Award-winning unisex luxury hair studio, HydraFacial skin bar, and bridal lounge in Indiranagar.",
        "agent_name": "Aura Luxe Concierge",
        "agent_lang": "hi",
        "hours": [
            (0, None, None, True),        # Monday closed
            *[(wd, "10:00", "21:00", False) for wd in range(1, 7)],
        ],
        "services": [
            ("Signature Haircut & Blowdry", "Precision cut, relaxing hair wash, and volume blowdry", 799.0, 45, 5, ServiceCategory.hair),
            ("Global Hair Color & Gloss", "Ammonia-free L'Oreal INOA global color with shine gloss", 3499.0, 90, 10, ServiceCategory.hair),
            ("Moroccan Keratin Hair Spa", "Deep nourishing argan keratin mask with steam therapy", 1800.0, 60, 5, ServiceCategory.spa),
            ("HydraGlow Facial", "4-step hydra-dermabrasion and vitamin-C infusion facial", 2499.0, 60, 10, ServiceCategory.skin),
            ("Gel Manicure & Spa Pedicure", "Cuticle care, exfoliation scrub, massage, and gel polish", 1499.0, 60, 5, ServiceCategory.nails),
            ("Party Makeup & Hair Styling", "HD soft-glam party look with curls or updo styling", 3999.0, 90, 10, ServiceCategory.makeup),
        ],
        "stylists": [
            ("Rohan Kapoor", "+919845011223", StaffType.stylist, "Creative Hair Director & Colorist", [0, 1, 2]),
            ("Meera Nair", "+919845044556", StaffType.makeup_artist, "Bridal & Editorial Makeup Artist", [0, 5]),
            ("Simran Kaur", "+919845077889", StaffType.therapist, "Dermal & HydraFacial Specialist", [2, 3]),
            ("Zoya Khan", "+919845099001", StaffType.therapist, "Nail Art & Hand/Foot Spa Expert", [4]),
        ],
        "work_weekdays": [1, 2, 3, 4, 5, 6],
        "shift": ("10:00", "21:00"),
        "break_window": ("14:00", "15:00"),
        "sample_bookings": [
            ("Ananya Sharma", "+919880112233", 0, 0, 11, 0, AppointmentSource.voice, "Prefers layered cut with light waves"),
            ("Vikramaditya Rao", "+919880445566", 2, 3, 15, 30, AppointmentSource.dashboard, "Sensitive skin — gentle serum"),
            ("Neha Kulkarni", "+919880778899", 1, 5, 17, 0, AppointmentSource.voice, "Sangeet guest look"),
        ],
    },
    {
        "slug": "velvet-scissors-mumbai",
        "name": "The Velvet Scissors Barbershop & Grooming Lounge",
        "business_type": BusinessType.barbershop,
        "plan": "starter",
        "owner_name": "Raghav Malhotra",
        "owner_email": "owner@velvetscissors.in",
        "city": "Mumbai",
        "address": "Shop 4, Pali Mala Road, Pali Hill, Bandra West, Mumbai, Maharashtra 400050",
        "phone": "+912226401122",
        "email": "bookings@velvetscissors.in",
        "description": "Boutique men's grooming lounge specializing in tailored fades, hot-towel shaves, and beard sculpting.",
        "agent_name": "Velvet Scissors Receptionist",
        "agent_lang": "hi",
        "hours": [
            *[(wd, "10:00", "14:30", False) for wd in range(7)],
            *[(wd, "15:30", "21:30", False) for wd in range(7)],
        ],
        "services": [
            ("Executive Haircut & Wash", "Tailored scissor/clipper fade with invigorating scalp wash", 599.0, 30, 5, ServiceCategory.hair),
            ("Royal Beard Sculpt & Hot Towel", "Precision beard trim, straight-razor line-up & eucalyptus steam", 449.0, 30, 5, ServiceCategory.beard),
            ("Haircut + Beard Grooming Combo", "Complete haircut, beard sculpt, and styling finish", 949.0, 50, 10, ServiceCategory.grooming),
            ("Charcoal Detox Men's Facial", "Deep pore cleansing facial for urban tan & oil control", 1299.0, 45, 5, ServiceCategory.skin),
            ("Champi Head & Shoulder Massage", "Traditional warm rosemary oil massage for stress relief", 499.0, 30, 5, ServiceCategory.spa),
        ],
        "stylists": [
            ("Vikram Rathore", "+919820112233", StaffType.barber, "Master Barber & Skin Fade Specialist", [0, 2, 4]),
            ("Armaan Sheikh", "+919820445566", StaffType.barber, "Beard Sculpting & Dermal Grooming", [1, 2, 3, 4]),
        ],
        "work_weekdays": [0, 1, 2, 3, 4, 5, 6],
        "shift": ("10:00", "21:30"),
        "break_window": ("14:30", "15:30"),
        "sample_bookings": [
            ("Siddharth Mehta", "+919821998877", 0, 2, 12, 0, AppointmentSource.voice, "Mid-fade + short boxed beard"),
            ("Kabir Joshi", "+919821665544", 1, 1, 18, 0, AppointmentSource.dashboard, "Hot towel shave before event"),
        ],
    },
    {
        "slug": "noor-bridal-ujjain",
        "name": "Noor Bridal & Beauty Studio",
        "business_type": BusinessType.bridal_studio,
        "plan": "luxury",
        "owner_name": "Farah Begum",
        "owner_email": "owner@noorbridal.in",
        "city": "Ujjain",
        "address": "24, Shaheed Park, Freeganj, Madhav Nagar, Ujjain, Madhya Pradesh 456010",
        "phone": "+917342558899",
        "email": "hello@noorbridal.in",
        "description": "Premier ladies beauty studio, HD & airbrush bridal makeup, keratin hair treatments, and nail extensions.",
        "agent_name": "Noor Bridal Concierge",
        "agent_lang": "hi",
        "hours": [
            (0, None, None, True),        # Monday closed
            *[(wd, "10:30", "20:30", False) for wd in range(1, 7)],
        ],
        "services": [
            ("HD Bridal Makeup Package", "Full bridal HD makeup, hairstyling, saree/lehenga draping & lashes", 14999.0, 150, 15, ServiceCategory.bridal),
            ("Pre-Bridal Gold Glow Facial", "24K gold radiance facial with de-tan & lymphatic massage", 2999.0, 75, 10, ServiceCategory.skin),
            ("Keratin Smooth Treatment", "Frizz-free keratin smoothening for silky manageable hair", 4499.0, 120, 10, ServiceCategory.hair),
            ("Threading, Waxing & Cleanup", "Rica Brazilian/full-arm wax, eyebrows & fruit cleanup", 899.0, 45, 5, ServiceCategory.skin),
            ("Festive Acrylic Nail Extensions", "French tip or chrome gel nail extensions with custom art", 1799.0, 60, 10, ServiceCategory.nails),
        ],
        "stylists": [
            ("Aisha Siddiqui", "+919826112233", StaffType.makeup_artist, "Lead Bridal & Airbrush Makeup Artist", [0, 1]),
            ("Pooja Verma", "+919826445566", StaffType.stylist, "Senior Hair Keratin & Nail Specialist", [1, 2, 3, 4]),
        ],
        "work_weekdays": [1, 2, 3, 4, 5, 6],
        "shift": ("10:30", "20:30"),
        "break_window": ("14:00", "15:00"),
        "sample_bookings": [
            ("Riya Tiwari", "+919826778899", 0, 0, 11, 30, AppointmentSource.voice, "Bridal trial consultation"),
            ("Sakshi Patidar", "+919826334455", 1, 2, 16, 0, AppointmentSource.dashboard, "Shoulder-length keratin"),
        ],
    },
]


async def seed():
    async with AsyncSessionLocal() as db:
        # 1. Superadmin account
        sa_email = "superadmin@salonai.in"
        sa_user = (await db.execute(select(User).where(User.email == sa_email))).scalar_one_or_none()
        if not sa_user:
            sa_user = User(
                email=sa_email,
                password_hash=hash_password("Admin@1234"),
                full_name="SalonAI Platform Admin",
                is_active=True,
                is_superadmin=True,
            )
            db.add(sa_user)
            await db.flush()
            print(f"✅ Superadmin created: {sa_email} / Admin@1234")
        else:
            print(f"ℹ️  Superadmin already exists: {sa_email}")

        tz = ZoneInfo("Asia/Kolkata")
        now_ist = datetime.now(tz=tz)
        # Pick upcoming non-Monday day for sample bookings so schedules always align
        booking_date = (now_ist + timedelta(days=1)).date()
        if booking_date.weekday() == 0:
            booking_date = booking_date + timedelta(days=1)

        # 2. Seed each realistic salon
        for s_data in SALONS_DATA:
            existing_tenant = (
                await db.execute(select(Tenant).where(Tenant.slug == s_data["slug"]))
            ).scalar_one_or_none()
            if existing_tenant:
                print(f"ℹ️  Salon '{s_data['name']}' already exists. Skipping.")
                continue

            owner = User(
                email=s_data["owner_email"],
                password_hash=hash_password("Demo@1234"),
                full_name=s_data["owner_name"],
                is_active=True,
                is_superadmin=False,
            )
            db.add(owner)
            await db.flush()

            tenant = Tenant(
                name=s_data["name"],
                slug=s_data["slug"],
                business_type=s_data["business_type"],
                timezone="Asia/Kolkata",
                status=TenantStatus.active,
                plan=s_data["plan"],
            )
            db.add(tenant)
            await db.flush()

            db.add(TenantSettings(
                tenant_id=tenant.id,
                default_language=s_data["agent_lang"],
                booking_rules={
                    "advance_booking_days": 30,
                    "cancellation_hours": 2,
                    "buffer_minutes": 5,
                },
            ))
            db.add(TenantMembership(
                tenant_id=tenant.id,
                user_id=owner.id,
                role=MemberRole.owner,
                status=MemberStatus.active,
            ))
            db.add(BusinessProfile(
                tenant_id=tenant.id,
                display_name=s_data["name"],
                phone=s_data["phone"],
                email=s_data["email"],
                address=s_data["address"],
                city=s_data["city"],
                description=s_data["description"],
            ))

            for wd, opens, closes, closed in s_data["hours"]:
                db.add(BusinessHours(
                    tenant_id=tenant.id,
                    weekday=wd,
                    opens_at=opens,
                    closes_at=closes,
                    is_closed=closed,
                ))

            service_objs: list[Service] = []
            for svc_name, svc_desc, price, dur, buf, cat in s_data["services"]:
                svc = Service(
                    tenant_id=tenant.id,
                    name=svc_name,
                    description=svc_desc,
                    price=price,
                    duration_minutes=dur,
                    buffer_minutes=buf,
                    category=cat,
                    is_active=True,
                )
                db.add(svc)
                service_objs.append(svc)
            await db.flush()

            stylist_objs: list[Staff] = []
            for st_name, st_phone, st_type, spec, svc_indices in s_data["stylists"]:
                st = Staff(
                    tenant_id=tenant.id,
                    name=st_name,
                    phone=st_phone,
                    staff_type=st_type,
                    specialization=spec,
                    is_active=True,
                )
                db.add(st)
                await db.flush()
                stylist_objs.append(st)

                for idx in svc_indices:
                    db.add(StaffService(
                        tenant_id=tenant.id,
                        staff_id=st.id,
                        service_id=service_objs[idx].id,
                    ))

                shift_start, shift_end = s_data["shift"]
                brk_start, brk_end = s_data["break_window"]
                for wd in s_data["work_weekdays"]:
                    db.add(StaffSchedule(
                        tenant_id=tenant.id,
                        staff_id=st.id,
                        weekday=wd,
                        start_time=shift_start,
                        end_time=shift_end,
                    ))
                    db.add(StaffBreak(
                        tenant_id=tenant.id,
                        staff_id=st.id,
                        weekday=wd,
                        start_time=brk_start,
                        end_time=brk_end,
                    ))

            agent = Agent(
                tenant_id=tenant.id,
                provider="vapi",
                name=s_data["agent_name"],
                language=s_data["agent_lang"],
                status=AgentStatus.draft,
            )
            db.add(agent)
            await db.flush()

            # Sample customers, appointments & a sample voice call transcript
            for idx, (c_name, c_phone, st_idx, svc_idx, hr, mn, src, note) in enumerate(s_data["sample_bookings"], start=1):
                cust = Customer(
                    tenant_id=tenant.id,
                    full_name=c_name,
                    phone=c_phone.replace("+91", ""),
                    notes=note,
                )
                db.add(cust)
                await db.flush()

                svc = service_objs[svc_idx]
                st = stylist_objs[st_idx]
                starts = datetime(booking_date.year, booking_date.month, booking_date.day, hr, mn, tzinfo=tz)
                ends = starts + timedelta(minutes=svc.duration_minutes)

                db.add(Appointment(
                    tenant_id=tenant.id,
                    customer_id=cust.id,
                    service_id=svc.id,
                    staff_id=st.id,
                    starts_at=starts,
                    ends_at=ends,
                    status=AppointmentStatus.confirmed,
                    source=src,
                    booking_reference=f"SLN{tenant.id.hex[:4].upper()}{idx}0",
                    notes=note,
                ))

                if src == AppointmentSource.voice and idx == 1:
                    cs = CallSession(
                        tenant_id=tenant.id,
                        agent_id=agent.id,
                        provider_call_id=f"demo-call-{s_data['slug']}-{idx}",
                        customer_phone=c_phone,
                        direction=CallDirection.browser,
                        status=CallStatus.completed,
                        started_at=now_ist - timedelta(hours=2),
                        ended_at=now_ist - timedelta(hours=1, minutes=57),
                    )
                    db.add(cs)
                    await db.flush()
                    db.add(CallTranscript(
                        tenant_id=tenant.id,
                        call_session_id=cs.id,
                        transcript=(
                            f"AI: नमस्ते! {s_data['name']} में आपका स्वागत है। कृपया बताइए, आप हिंदी में बात करना चाहेंगे, या English में?\n"
                            f"User: Hindi में।\n"
                            f"AI: जी बिल्कुल, बताइए आपको किस सेवा का अपॉइंटमेंट चाहिए?\n"
                            f"User: मुझे {svc.name} करवाना है।\n"
                            f"AI: ज़रूर, {st.name} के साथ सुबह {hr} बजे का समय उपलब्ध है। क्या मैं यह समय पक्का कर दूँ?\n"
                            f"User: हाँ, पक्का कर दीजिए।"
                        ),
                    ))

            print(f"✅ Seeded salon: {s_data['name']} ({s_data['city']}) — {s_data['owner_email']} / Demo@1234")

        await db.commit()
        print("\n🎉 SalonAI database seed complete!")


if __name__ == "__main__":
    asyncio.run(seed())
