"""
Ngrok Tunnel Auto-Detection & Vapi Sync Helper.
Detects an active local ngrok tunnel (http://127.0.0.1:4040/api/tunnels),
updates BACKEND_URL in .env + runtime settings, and syncs Vapi assistants.
"""
import logging
import re
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.agent import Agent, AgentStatus
from app.models.tenant import Tenant, TenantStatus
from app.voice.vapi.assistant_factory import AssistantFactory

logger = logging.getLogger(__name__)

NGROK_API_URL = "http://127.0.0.1:4040/api/tunnels"


def _find_env_file() -> Path | None:
    here = Path(__file__).resolve()
    candidates = [
        Path.cwd() / ".env",
        Path.cwd().parent / ".env",
        here.parents[3] / ".env",
        here.parents[4] / ".env",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


async def detect_active_ngrok_url(timeout: float = 1.5) -> str | None:
    """Return the active HTTPS ngrok public_url if ngrok is running locally."""
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.get(NGROK_API_URL)
            if res.status_code != 200:
                return None
            tunnels = res.json().get("tunnels") or []
    except Exception:
        return None

    https_urls: list[tuple[bool, str]] = []
    for tun in tunnels:
        pub = str(tun.get("public_url") or "").strip()
        if not pub.startswith("https://"):
            continue
        addr = str((tun.get("config") or {}).get("addr") or "")
        is_port_8000 = ":8000" in addr or addr.endswith("8000")
        https_urls.append((is_port_8000, pub.rstrip("/")))

    if not https_urls:
        return None
    https_urls.sort(key=lambda item: item[0], reverse=True)
    return https_urls[0][1]


def update_backend_url(new_url: str) -> bool:
    """Update runtime settings.BACKEND_URL and persist it into .env."""
    clean = new_url.strip().rstrip("/")
    if not clean:
        return False

    settings.BACKEND_URL = clean

    env_path = _find_env_file()
    if not env_path:
        return True

    content = env_path.read_text(encoding="utf-8")
    pattern = re.compile(r"^BACKEND_URL=.*$", re.MULTILINE)
    replacement = f"BACKEND_URL={clean}"
    if pattern.search(content):
        updated = pattern.sub(replacement, content, count=1)
    else:
        sep = "" if content.endswith("\n") else "\n"
        updated = f"{content}{sep}{replacement}\n"

    if updated != content:
        env_path.write_text(updated, encoding="utf-8")
        logger.info("Updated BACKEND_URL in %s -> %s", env_path, clean)
    return True


async def sync_salons_to_vapi(
    db: AsyncSession,
    *,
    include_drafts: bool = False,
) -> dict[str, Any]:
    """Publish/sync salon AI assistants to Vapi using the current settings.BACKEND_URL."""
    tenants = (
        await db.execute(select(Tenant).where(Tenant.status == TenantStatus.active))
    ).scalars().all()

    synced: list[str] = []
    failed: list[dict[str, str]] = []
    factory = AssistantFactory(db)

    for tenant in tenants:
        query = select(Agent).where(Agent.tenant_id == tenant.id)
        if not include_drafts:
            query = query.where(Agent.status == AgentStatus.active)
        agent = (await db.execute(query.limit(1))).scalar_one_or_none()
        if not agent:
            continue
        try:
            await factory.publish_agent(
                tenant,
                agent,
                sync_remote=bool(settings.VAPI_PRIVATE_API_KEY),
            )
            synced.append(tenant.name)
        except Exception as exc:
            logger.exception("Failed syncing Vapi assistant for %s", tenant.name)
            failed.append({"salon": tenant.name, "error": str(exc)})

    return {
        "backend_url": settings.BACKEND_URL,
        "synced_count": len(synced),
        "synced_salons": synced,
        "failed": failed,
    }
