# SalonAI 💇‍♀️✨

> **Multi-Tenant AI Voice Appointment Booking SaaS — Salon, Spa & Grooming Studio Edition**

SalonAI is a full-stack, multi-tenant voice AI platform built for salons, unisex studios, barbershops, and bridal studios. Clients can browse salons on the public voice portal, speak directly with each salon's bilingual **Hindi & English AI Receptionist** in the browser, check real-time stylist availability, and book, reschedule, or cancel appointments naturally — while salon owners and the Superadmin manage bookings, stylists, services, voice agents, call logs, and analytics from a modern studio dashboard.

---

## ✨ Key Features

- **Browser-Based Public Voice Portal**
  - Discover active salons, explore services & stylists, and start an instant live voice call right from the browser (`@vapi-ai/web`).
  - Realistic phone ringback tone while connecting and an optional **Turn-Based Mic** toggle to prevent speaker echo.
- **Bilingual Hindi & English Voice Concierge**
  - Supports natural Hindi and English conversations with session language consistency.
  - Speaks prices, durations, dates, time slots, and booking references naturally, captures 10-digit mobile numbers across turns, and ends calls politely after confirmation.
- **Real-Time, Conflict-Free Scheduling**
  - Live stylist and slot availability checks with PostgreSQL `btree_gist` exclusion protection to prevent double-bookings across stylists and services.
- **Salon Owner Atelier Dashboard**
  - Manage appointments, customers, stylists, service catalogs, AI voice receptionist settings, call transcripts, business hours, and booking analytics.
- **Multi-Tenant Superadmin Console**
  - Manage tenant salons, monitor webhook/tunnel health, and sync salon AI assistants cleanly.

---

## 🏗️ How It Works

```mermaid
flowchart LR
    Browser["Browser Client\n(React + @vapi-ai/web)"] <-->|WebRTC Voice| Vapi["Vapi Cloud\n(Deepgram Nova-3 + GPT-4o mini + Azure/ElevenLabs)"]
    Vapi <-->|"HTTPS Tool Webhooks"| API["FastAPI Backend\n(Availability & Appointment Engines)"]
    API <--> DB[("PostgreSQL 16\n(btree_gist)")]
```

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3.12+, FastAPI (async), SQLAlchemy 2.x (async), Alembic |
| **Database** | PostgreSQL 16 (`btree_gist`) |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, TanStack Query |
| **Voice AI** | `@vapi-ai/web`, Vapi, OpenAI `gpt-4o-mini`, Deepgram `nova-3`, Azure Neural / ElevenLabs TTS |
| **Deployment** | Docker & Docker Compose |

---

## 🚀 Getting Started

### Prerequisites

- **Python** `>= 3.12`
- **Node.js** & `npm`
- **PostgreSQL 16** (with database `salon_ai`)
- **ngrok** (for exposing local backend webhooks over HTTPS during development)
- A **Vapi** account for browser voice and webhook integration

### 1. Configure Environment

Create your local `.env` file from the template and fill in your database, Vapi, and application settings:

```powershell
Copy-Item .env.example .env
```

> `.env` is ignored by Git (`.gitignore`) so local credentials stay private.

### 2. Run Locally

```powershell
# Backend
cd backend
python -m venv venv
.\venv\Scripts\activate
pip install -e ".[dev]"
alembic upgrade head
python -m app.scripts.seed_salons
uvicorn app.main:app --reload --port 8000
```

In a new terminal:

```powershell
# Frontend
cd frontend
npm install
npm run dev
```

Or on Windows (after initial setup), use the one-command launcher to start ngrok, sync assistants, and launch both servers:

```powershell
.\start_salonai.ps1
```

- **App URL:** `http://localhost:5173`
- **API Health Check:** `http://localhost:8000/health`

### 3. Run with Docker Compose

```powershell
docker compose up --build
```

---

## 🧪 Running Tests & Build Checks

```powershell
# Backend tests
cd backend
.\venv\Scripts\python.exe -m pytest -v

# Frontend production build check
cd frontend
npm run build
```

---

## 🤝 Contributing

1. Fork the repository and create a feature branch.
2. Add any new configuration keys to `.env.example` (never commit `.env`).
3. Ensure backend tests (`pytest -v`) and frontend build (`npm run build`) pass before opening a Pull Request.
