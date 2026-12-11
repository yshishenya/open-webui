"""One-off return mail for the pre-existing audience: settings, control group, send-time facts and content."""

import hashlib
import os
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING
from urllib.parse import urlencode

from open_webui.models.auths import Auth
from open_webui.models.billing_wallet import UsageEvent, Wallet
from open_webui.models.email_delivery import DeliveryView, EmailDelivery, enqueue_email
from open_webui.models.email_preferences import EmailPreference, preference_for_user
from open_webui.models.task_success import TaskSuccess
from open_webui.models.users import User
from sqlalchemy import and_, exists, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from open_webui.utils.airis.email_scenarios import EmailQueueConfig, ScenarioDecision

DAY = 86400
RETURN_WINDOW_DAYS = 14
ACTIVE_WINDOW_DAYS = 7
RECHECK_SECONDS = 300
MIN_BALANCE_KOPEKS = 5000
CHAT_URL = 'https://chat.airis.you/'
KEY_PATTERN = re.compile(r'[a-zA-Z0-9_-]{1,64}')
GREETING_EXTRA = " -'’"
SURNAME_ENDINGS = ('ов', 'ова', 'ев', 'ева', 'ёв', 'ёва', 'ин', 'ина', 'ын', 'ына', 'ский', 'ская', 'цкий', 'цкая')
SURNAME_ENDINGS += ('ко', 'ук', 'юк', 'ян', 'ых', 'их')
# Given names that end like a surname; without them «Марина Иванова» would look ambiguous.
GIVEN_NAMES = frozenset(
    'марина ирина алина арина карина полина кристина екатерина валентина валентин константин каролина ангелина '
    'галина регина сабина альбина эвелина василина севастьян мартин августин устин'.split()
)
MOSCOW = timezone(timedelta(hours=3))
MONTHS = (
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
)
SUBJECTS = {
    'new': 'С чего начать в AIRIS: три готовые задачи',
    'tried': 'Что изменилось в AIRIS',
}
Cursor = tuple[int, str]


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, '').strip() or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class ReturnCampaign:
    key: str = ''
    registered_before: int = 0
    holdout_percent: int = 15
    send_at: int = 0

    @classmethod
    def from_env(cls) -> 'ReturnCampaign':
        """A malformed value switches the campaign off instead of breaking the whole queue."""
        key = os.getenv('AIRIS_EMAIL_RETURN_CAMPAIGN', '')
        return cls(
            key=key if KEY_PATTERN.fullmatch(key) else '',
            registered_before=_int_env('AIRIS_EMAIL_RETURN_REGISTERED_BEFORE', 0),
            holdout_percent=min(max(_int_env('AIRIS_EMAIL_RETURN_HOLDOUT_PERCENT', 15), 0), 50),
            send_at=max(_int_env('AIRIS_EMAIL_RETURN_SEND_AT', 0), 0),
        )

    @property
    def active(self) -> bool:
        return bool(self.key) and self.registered_before > 0


def in_holdout(key: str, user_id: str, percent: int) -> bool:
    """Stable per campaign and account: a retry or restart never moves anyone between groups."""
    return int(hashlib.sha256(f'{key}:{user_id}'.encode()).hexdigest()[:8], 16) % 100 < percent


def _surname_like(word: str) -> bool:
    lowered = word.lower()
    return len(lowered) > 4 and lowered not in GIVEN_NAMES and lowered.endswith(SURNAME_ENDINGS)


def safe_greeting(name: str | None) -> str:
    """Display names are free text: only a plain, normally written name is repeated back to the person."""
    value = (name or '').strip()
    words = value.split()
    plain = 2 <= len(value) <= 40 and len(words) <= 3 and all(c.isalpha() or c in GREETING_EXTRA for c in value)
    if not plain or value[0].islower() or (len(value) > 3 and value.isupper()):
        return 'Здравствуйте!'
    # «Имя Фамилия» is greeted by the first name, but only when the word order is unambiguous.
    if len(words) == 2 and _surname_like(words[1]) and not _surname_like(words[0]):
        value = words[0]
    return f'Здравствуйте, {value}!'


async def topup_balance(session: AsyncSession, user_id: str, now: int) -> tuple[int, int | None]:
    """Spendable top-up money and its expiry; an expired top-up is already gone, so it counts as zero."""
    wallet = await session.scalar(select(Wallet).where(Wallet.user_id == user_id, Wallet.currency == 'RUB'))
    if not wallet or (wallet.topup_expires_at and wallet.topup_expires_at <= now):
        return 0, None
    return wallet.balance_topup_kopeks, wallet.topup_expires_at


async def return_candidates(
    session: AsyncSession, config: 'EmailQueueConfig', campaign: ReturnCampaign, limit: int, cursor: Cursor
) -> list[User]:
    query = (
        select(User)
        .join(Auth, Auth.id == User.id)
        .join(EmailPreference, EmailPreference.user_id == User.id)
        .where(
            User.role == 'user',
            Auth.active.is_(True),
            User.email_verified.is_(True),
            EmailPreference.subscribed.is_(True),
            User.created_at < campaign.registered_before,
            ~exists(
                select(EmailDelivery.id)
                .correlate(User)
                .where(
                    EmailDelivery.user_id == User.id,
                    EmailDelivery.type == 'return_news',
                    EmailDelivery.scenario_key == campaign.key,
                )
            ),
            or_(User.created_at > cursor[0], and_(User.created_at == cursor[0], User.id > cursor[1])),
        )
        .order_by(User.created_at, User.id)
        .limit(limit)
    )
    if config.pilot_only:
        query = query.where(User.id.in_(config.pilot_user_ids))
    return list((await session.scalars(query)).all())


async def reconcile_return_news(
    session: AsyncSession,
    config: 'EmailQueueConfig',
    campaign: ReturnCampaign,
    now: int,
    limit: int,
    cursor: Cursor = (0, ''),
) -> tuple[int, Cursor]:
    """Insert in the caller's transaction; returns the planned count and the cursor to use after its commit."""
    if not campaign.active or config.observation_scope_id:
        return 0, (0, '')
    users = await return_candidates(session, config, campaign, limit, cursor)
    count = 0
    for user in users:
        if not (await preference_for_user(session, user, now)).can_receive:
            continue
        if config.dry_run:
            count += 1
            continue
        # A start time lets the whole audience be planned and checked before the first email leaves.
        due_at = max(now, campaign.send_at)
        job_id = await enqueue_email(
            session, user.id, 'return_news', campaign.key, due_at, due_at + RETURN_WINDOW_DAYS * DAY
        )
        if job_id is None:
            continue
        count += 1
        # A pilot run must reach its address, and a person with money on the balance is told about it:
        # neither is part of the comparison.
        funded = (await topup_balance(session, user.id, now))[0] >= MIN_BALANCE_KOPEKS
        if not config.pilot_only and not funded and in_holdout(campaign.key, user.id, campaign.holdout_percent):
            # Same transaction as the insert: the control row can never be claimed.
            await session.execute(
                update(EmailDelivery)
                .where(EmailDelivery.id == job_id)
                .values(status='suppressed', reason='holdout', updated_at=now)
            )
    return count, ((users[-1].created_at, users[-1].id) if len(users) == limit else (0, ''))


def return_news_decision(
    user: User, job: DeliveryView, campaign: ReturnCampaign, now: int, pilot: bool = False
) -> 'ScenarioDecision':
    """A pilot address is usually an account in daily use, so the recent-activity rule is skipped for it."""
    from open_webui.utils.airis.email_scenarios import ScenarioDecision

    if not campaign.active or campaign.key != job.scenario_key:
        return ScenarioDecision('release_disabled', now + RECHECK_SECONDS)
    if not pilot and user.last_active_at is not None and now - user.last_active_at < ACTIVE_WINDOW_DAYS * DAY:
        return ScenarioDecision('activation')
    return ScenarioDecision()


def russian_date(timestamp: int) -> str:
    moment = datetime.fromtimestamp(timestamp, MOSCOW)
    return f'{moment.day} {MONTHS[moment.month - 1]} {moment.year} года'


async def return_context(session: AsyncSession, user: User, job: DeliveryView, now: int) -> dict[str, str]:
    """Segment is derived from current facts at send time, never from the moment the row was created."""
    kopeks, expires_at = await topup_balance(session, user.id, now)
    balance = until = ''
    if kopeks >= MIN_BALANCE_KOPEKS:
        segment = 'balance'
        balance = str(kopeks // 100)
        until = russian_date(expires_at) if expires_at else ''
    elif await session.scalar(select(UsageEvent.id).where(UsageEvent.user_id == user.id).limit(1)) or (
        await session.scalar(select(TaskSuccess.operation_id).where(TaskSuccess.user_id == user.id).limit(1))
    ):
        segment = 'tried'
    else:
        segment = 'new'
    query = urlencode(
        [
            ('utm_source', 'airis'),
            ('utm_medium', 'email'),
            ('utm_campaign', job.scenario_key),
            ('utm_content', f'return_{segment}'),
        ]
    )
    return {
        'segment': segment,
        'subject': SUBJECTS.get(segment) or f'На вашем балансе в AIRIS {balance} ₽',
        'balance': balance,
        'balance_until': until,
        'chat_url': f'{CHAT_URL}?{query}',
    }
