"""
Tenant management routes for salons.
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.responses import APIResponse
from app.models.tenant import (
    BusinessType, MemberRole, MemberStatus, Tenant, TenantMembership, TenantSettings, User,
)
from app.schemas.tenant import (
    CreateTenantRequest, InviteMemberRequest, MemberOut,
    TenantOut, UpdateMemberRequest, UpdateTenantRequest,
)
from app.tenancy.context import CurrentTenant, CurrentUser

router = APIRouter(prefix="/tenants", tags=["tenants"])


@router.get("", response_model=APIResponse[list[TenantOut]])
async def list_my_tenants(user: CurrentUser, db: AsyncSession = Depends(get_db)):
    """List all active salons the current user belongs to."""
    result = await db.execute(
        select(Tenant)
        .join(TenantMembership, TenantMembership.tenant_id == Tenant.id)
        .where(
            TenantMembership.user_id == user.id,
            TenantMembership.status == MemberStatus.active,
        )
    )
    return APIResponse.ok([TenantOut.model_validate(t) for t in result.scalars().all()])


@router.post("", response_model=APIResponse[TenantOut])
async def create_tenant(
    body: CreateTenantRequest,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Tenant).where(Tenant.slug == body.slug))
    if result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Slug already taken")

    tenant = Tenant(
        name=body.name,
        slug=body.slug,
        business_type=BusinessType(body.business_type.value),
        timezone=body.timezone,
    )
    db.add(tenant)
    await db.flush()

    db.add(TenantSettings(tenant_id=tenant.id))
    db.add(TenantMembership(
        tenant_id=tenant.id,
        user_id=user.id,
        role=MemberRole.owner,
        status=MemberStatus.active,
    ))
    await db.flush()
    await db.refresh(tenant)
    return APIResponse.ok(TenantOut.model_validate(tenant), "Salon created successfully")


@router.get("/current", response_model=APIResponse[TenantOut])
async def get_current_tenant(ctx: CurrentTenant):
    return APIResponse.ok(TenantOut.model_validate(ctx.tenant))


@router.patch("/current", response_model=APIResponse[TenantOut])
async def update_tenant(
    body: UpdateTenantRequest,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    ctx.require_role(MemberRole.owner, MemberRole.manager)
    result = await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    tenant = result.scalar_one()
    if body.name:
        tenant.name = body.name
    if body.timezone:
        tenant.timezone = body.timezone
    await db.flush()
    await db.refresh(tenant)
    return APIResponse.ok(TenantOut.model_validate(tenant))


@router.get("/current/members", response_model=APIResponse[list[MemberOut]])
async def list_members(ctx: CurrentTenant, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(TenantMembership).where(TenantMembership.tenant_id == ctx.tenant_id)
    )
    return APIResponse.ok([MemberOut.model_validate(m) for m in result.scalars().all()])


@router.post("/current/members", response_model=APIResponse[MemberOut])
async def invite_member(
    body: InviteMemberRequest,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    ctx.require_role(MemberRole.owner, MemberRole.manager)
    result = await db.execute(select(User).where(User.id == body.user_id))
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="User not found")

    membership = TenantMembership(
        tenant_id=ctx.tenant_id,
        user_id=body.user_id,
        role=MemberRole(body.role),
        status=MemberStatus.invited,
    )
    db.add(membership)
    await db.flush()
    await db.refresh(membership)
    return APIResponse.ok(MemberOut.model_validate(membership))


@router.patch("/current/members/{member_id}", response_model=APIResponse[MemberOut])
async def update_member(
    member_id: uuid.UUID,
    body: UpdateMemberRequest,
    ctx: CurrentTenant,
    db: AsyncSession = Depends(get_db),
):
    ctx.require_role(MemberRole.owner)
    result = await db.execute(
        select(TenantMembership).where(
            TenantMembership.id == member_id,
            TenantMembership.tenant_id == ctx.tenant_id,
        )
    )
    member = result.scalar_one_or_none()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    member.role = MemberRole(body.role)
    await db.flush()
    await db.refresh(member)
    return APIResponse.ok(MemberOut.model_validate(member))
