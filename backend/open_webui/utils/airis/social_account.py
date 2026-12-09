"""Social login uses the same credentials and address proof as email signup."""

import logging
import secrets
import time
import uuid

from fastapi import HTTPException
from open_webui.constants import ERROR_MESSAGES
from open_webui.internal.db import get_async_db_context
from open_webui.models.auths import Auth, Auths
from open_webui.models.config import Config
from open_webui.models.email_preferences import valid_product_address
from open_webui.models.email_verification import EmailVerificationToken, EmailVerificationTokens
from open_webui.models.users import User, UserModel, Users
from open_webui.utils.auth import get_password_hash
from pydantic import BaseModel, EmailStr, StrictStr, TypeAdapter, ValidationError, field_validator
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

log = logging.getLogger(__name__)


class VKIdentity(BaseModel):
    """Only construct from the authenticated server user_info response."""

    user_id: StrictStr
    email: str = ''
    first_name: str = ''
    last_name: str = ''
    avatar: str = ''

    @field_validator('email', 'first_name', 'last_name', 'avatar', mode='before')
    @classmethod
    def optional_profile_text(cls, value: object) -> str:
        return value if isinstance(value, str) else ''

    @field_validator('user_id', mode='before')
    @classmethod
    def positive_id(cls, value: object) -> str:
        if isinstance(value, bool) or not isinstance(value, (str, int)):
            raise ValueError('Missing VK identity')
        result = str(value)
        if not result.isascii() or not result.isdecimal() or int(result) <= 0:
            raise ValueError('Invalid VK identity')
        return str(int(result))


async def require_active_social_account(
    user: UserModel,
    db: AsyncSession | None,
    *,
    repair_legacy_vk: bool = False,
    provider_email: str | None = None,
) -> None:
    """Accept the exact current address supplied by the authenticated provider."""
    async with get_async_db_context(db) as session:
        stored = await session.get(User, user.id, with_for_update=True, populate_existing=True)
        if stored is None:
            raise HTTPException(403, detail='Account is unavailable')
        credential = await session.get(Auth, user.id, populate_existing=True)
        if credential is None and repair_legacy_vk:
            credential = Auth(
                id=user.id,
                email=stored.email,
                password=await get_password_hash(secrets.token_urlsafe(32)),
                active=True,
                session_stamp=str(uuid.uuid4()),
            )
            session.add(credential)
        if credential is None or not credential.active:
            await session.rollback()
            raise HTTPException(403, detail='Account is unavailable')
        if (
            provider_email
            and provider_email.lower() == stored.email.lower()
            and valid_product_address(stored.email)
            and not stored.email_verified
        ):
            stored.email_verified = True
            await session.execute(delete(EmailVerificationToken).where(EmailVerificationToken.user_id == user.id))
        await session.commit()


async def ensure_verification_link(user: UserModel, db: AsyncSession | None) -> bool:
    """Submit a proof link at most once per hour on authenticated password attempts."""
    from open_webui.utils.email import email_service

    if not valid_product_address(user.email) or not email_service.is_configured():
        return False
    try:
        async with get_async_db_context(db) as session:
            stored = await session.get(User, user.id, with_for_update=True, populate_existing=True)
            credential = await session.get(Auth, user.id, populate_existing=True)
            if (
                stored is None
                or stored.email != user.email
                or stored.email_verified
                or credential is None
                or not credential.active
            ):
                await session.commit()
                return False
            now = int(time.time())
            tokens = await EmailVerificationTokens.get_tokens_by_user_id(user.id, db=session)
            if any(
                token.email == user.email
                and token.expires_at > now
                and token.created_at > now - 3600
                for token in tokens
            ):
                await session.commit()
                return True
            token = await EmailVerificationTokens.create_verification_token(user.id, user.email, db=session)
        return bool(token and await email_service.send_verification_email(user.email, user.name, token.token))
    except Exception as error:
        if db is not None:
            await db.rollback()
        log.error('Email verification user=%s error_type=%s', user.id, type(error).__name__)
        return False


async def get_or_create_vk_account(name: str, email: str, image: str, subject: str, db: AsyncSession) -> UserModel:
    """Resolve the authenticated VK binding before requiring a signup address."""
    user = await Users.get_user_by_oauth_sub('vk', subject, db=db)
    if user:
        return user
    try:
        email = str(TypeAdapter(EmailStr).validate_python(email)).lower()
    except ValidationError:
        reason = 'missing_provider_email' if not email.strip() else 'invalid_provider_email'
        log.warning('VK signup rejected: %s', reason)
        raise HTTPException(
            400,
            detail='VK ID не передал корректную электронную почту. Добавьте почту в настройках VK ID '
            'и разрешите её передачу AIRIS, затем повторите вход. Или войдите в AIRIS по почте.',
            headers={'X-Airis-Auth-Error': 'provider_email_required'},
        ) from None
    if await Users.get_user_by_email(email, db=db):
        raise HTTPException(400, detail=ERROR_MESSAGES.EMAIL_TAKEN)
    user = await Auths.insert_new_auth(
        email=email,
        password=await get_password_hash(secrets.token_urlsafe(32)),
        name=name,
        profile_image_url=image,
        role=await Config.get('ui.default_user_role'),
        oauth={'vk': {'sub': subject}},
        db=db,
    )
    if not user:
        raise HTTPException(500, detail='Failed to create user')
    log.info('Created new user %s via VK', user.id)
    if await Users.get_num_users(db=db) == 1:
        await Users.update_user_role_by_id(user.id, 'admin', db=db)
        user = await Users.get_user_by_id(user.id, db=db)
        await Config.upsert({'ui.enable_signup': False})
    return user
