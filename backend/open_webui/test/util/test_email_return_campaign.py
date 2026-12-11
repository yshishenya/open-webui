"""One-off return mail: audience, control group, idempotency, send-time facts and message context."""

import hashlib
import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import get_args

import pytest
import pytest_asyncio
from open_webui.internal.db import Base
from open_webui.models import auths, users
from open_webui.models import email_delivery as journal
from open_webui.models import email_preferences as prefs
from open_webui.models.auths import Auth
from open_webui.models.billing_wallet import LedgerEntry, Payment, UsageEvent, Wallet
from open_webui.models.task_success import TaskSuccess
from open_webui.models.users import User
from open_webui.utils import email
from open_webui.utils.airis import email_queue as worker
from open_webui.utils.airis import email_return as ret
from open_webui.utils.airis import email_scenarios as scenarios
from open_webui.utils.airis.email_onboarding import onboarding_context
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

DAY = scenarios.DAY
KEY = 'return-2026-12'
ENV_KEY, ENV_BEFORE, ENV_PERCENT = (
    'AIRIS_EMAIL_RETURN_CAMPAIGN',
    'AIRIS_EMAIL_RETURN_REGISTERED_BEFORE',
    'AIRIS_EMAIL_RETURN_HOLDOUT_PERCENT',
)
NEUTRAL = 'Здравствуйте!'


@pytest_asyncio.fixture
async def database(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "return.db"}')
    tables = [
        User.__table__,
        Auth.__table__,
        prefs.EmailPreference.__table__,
        prefs.EmailPreferenceEvent.__table__,
        prefs.EmailUnsubscribeToken.__table__,
        TaskSuccess.__table__,
        Payment.__table__,
        LedgerEntry.__table__,
        Wallet.__table__,
        UsageEvent.__table__,
        journal.EmailDelivery.__table__,
        journal.EmailTransportWindow.__table__,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(lambda sync: Base.metadata.create_all(sync, tables=tables))
    factory = async_sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def context(db: AsyncSession | None = None) -> AsyncIterator[AsyncSession]:
        if db is not None:
            yield db
        else:
            async with factory() as session:
                yield session

    for module in [journal, prefs, users, auths, worker, scenarios]:
        monkeypatch.setattr(module, 'get_async_db_context', context)
    monkeypatch.setattr(auths, 'get_async_db', context)
    monkeypatch.setattr(scenarios, '_account_cursor', (0, ''))
    monkeypatch.setattr(scenarios, '_payment_cursor', (0, ''))
    monkeypatch.setattr(scenarios, '_return_cursor', (0, ''))
    monkeypatch.setattr(email, 'AIRIS_PRODUCT_EMAILS_ENABLED', True)
    monkeypatch.setattr(email, 'FRONTEND_URL', 'https://chat.airis.you')
    monkeypatch.setenv('FRONTEND_URL', 'https://chat.airis.you')
    for name in (ENV_KEY, ENV_BEFORE, ENV_PERCENT):
        monkeypatch.delenv(name, raising=False)
    clock = int(time.time())
    monkeypatch.setattr(time, 'time', lambda: clock)
    yield factory
    async with engine.begin() as conn:
        await conn.run_sync(lambda sync: Base.metadata.drop_all(sync, tables=tables))
    await engine.dispose()


def enable(monkeypatch: pytest.MonkeyPatch, key: str = KEY, percent: int = 0) -> int:
    """Campaign on; returns the registration cutoff (users default to 100 days old, the cutoff is 30 days ago)."""
    before = int(time.time()) - 30 * DAY
    monkeypatch.setenv(ENV_KEY, key)
    monkeypatch.setenv(ENV_BEFORE, str(before))
    monkeypatch.setenv(ENV_PERCENT, str(percent))
    monkeypatch.setenv('AIRIS_EMAIL_PILOT_ONLY', 'false')
    return before


def queue_config(**changes: object) -> scenarios.EmailQueueConfig:
    values: dict[str, object] = {'enabled': True, 'dry_run': False, 'pilot_only': False}
    values.update(changes)
    return scenarios.EmailQueueConfig(**values)  # type: ignore[arg-type]


async def add_user(
    factory: async_sessionmaker[AsyncSession],
    user_id: str,
    *,
    created_at: int | None = None,
    role: str = 'user',
    verified: bool = True,
    active: bool = True,
    subscribed: bool | None = True,
    name: str = 'Анна',
    last_active_at: int | None = None,
) -> None:
    now = int(time.time())
    address = f'person-{user_id}@airis.you'
    async with factory() as session:
        session.add(
            User(
                id=user_id,
                email=address,
                name=name,
                role=role,
                email_verified=verified,
                created_at=now - 100 * DAY if created_at is None else created_at,
                updated_at=now,
                last_active_at=now - 30 * DAY if last_active_at is None else last_active_at,
            )
        )
        session.add(Auth(id=user_id, email=address, password='unused', active=active))
        await session.commit()
    if subscribed is not None:
        await prefs.set_product_preference(user_id, subscribed, 'settings')


async def return_rows(factory: async_sessionmaker[AsyncSession]) -> dict[str, journal.EmailDelivery]:
    async with factory() as session:
        found = await session.scalars(select(journal.EmailDelivery).where(journal.EmailDelivery.type == 'return_news'))
        return {row.user_id: row for row in found}


async def job_view(factory: async_sessionmaker[AsyncSession], user_id: str, key: str = KEY) -> journal.DeliveryView:
    """Queue the one return job of a user (or fetch the existing one) in its own committed transaction."""
    now = int(time.time())
    async with factory() as session:
        await journal.enqueue_email(session, user_id, 'return_news', key, now, now + 14 * DAY)
        await session.commit()
        row = await session.scalar(
            select(journal.EmailDelivery).where(
                journal.EmailDelivery.user_id == user_id, journal.EmailDelivery.type == 'return_news'
            )
        )
        return journal.DeliveryView.model_validate(row)


async def decide(factory: async_sessionmaker[AsyncSession], user_id: str) -> scenarios.ScenarioDecision:
    job = await job_view(factory, user_id)
    async with factory() as session:
        user = await session.get(User, user_id)
        return await scenarios.scenario_decision(session, user, job, int(time.time()))


async def context_for(factory: async_sessionmaker[AsyncSession], user_id: str) -> dict[str, str]:
    job = await job_view(factory, user_id)
    async with factory() as session:
        user = await session.get(User, user_id)
        return await ret.return_context(session, user, job, int(time.time()))


# --- settings and pure helpers ---------------------------------------------------------------------------------------


def test_settings_are_off_by_default_and_validated(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (ENV_KEY, ENV_BEFORE, ENV_PERCENT):
        monkeypatch.delenv(name, raising=False)
    off = ret.ReturnCampaign.from_env()
    assert not off.active and off.key == '' and off.registered_before == 0 and off.holdout_percent == 15

    monkeypatch.setenv(ENV_BEFORE, '1800000000')
    assert not ret.ReturnCampaign.from_env().active  # cutoff without a key
    for bad_key in ['', 'has space', 'ключ', 'a' * 65, 'key\n', 'a/b', 'a.b']:
        monkeypatch.setenv(ENV_KEY, bad_key)
        assert not ret.ReturnCampaign.from_env().active, bad_key
    for good_key in ['a', 'Return_2026-12', 'a' * 64]:
        monkeypatch.setenv(ENV_KEY, good_key)
        assert ret.ReturnCampaign.from_env().active and ret.ReturnCampaign.from_env().key == good_key

    monkeypatch.setenv(ENV_KEY, KEY)
    for cutoff in ['0', '-5', 'soon']:
        monkeypatch.setenv(ENV_BEFORE, cutoff)
        assert not ret.ReturnCampaign.from_env().active, cutoff
    monkeypatch.setenv(ENV_BEFORE, '1800000000')
    for raw, expected in [('0', 0), ('15', 15), ('50', 50), ('99', 50), ('-4', 0), ('many', 15), ('', 15)]:
        monkeypatch.setenv(ENV_PERCENT, raw)
        assert ret.ReturnCampaign.from_env().holdout_percent == expected, raw


def test_holdout_is_a_stable_function_of_key_and_user() -> None:
    def expected(key: str, user_id: str, percent: int) -> bool:
        return int(hashlib.sha256(f'{key}:{user_id}'.encode()).hexdigest()[:8], 16) % 100 < percent

    ids = [f'user-{number}' for number in range(400)]
    for percent in [0, 15, 50]:
        assert [ret.in_holdout(KEY, user_id, percent) for user_id in ids] == [
            expected(KEY, user_id, percent) for user_id in ids
        ]
    assert not any(ret.in_holdout(KEY, user_id, 0) for user_id in ids)
    share = sum(ret.in_holdout(KEY, user_id, 15) for user_id in ids) / len(ids)
    assert 0.08 < share < 0.22
    # A different campaign key draws a different, equally stable control group.
    assert [ret.in_holdout('other', user_id, 50) for user_id in ids] != [ret.in_holdout(KEY, i, 50) for i in ids]
    assert ret.in_holdout(KEY, 'user-1', 50) == ret.in_holdout(KEY, 'user-1', 50)
    # Raising the share only adds people to the control group.
    assert all(ret.in_holdout(KEY, i, 50) for i in ids if ret.in_holdout(KEY, i, 15))


@pytest.mark.parametrize(
    'name,expected',
    [
        ('Анна', 'Здравствуйте, Анна!'),
        ('  Анна  ', 'Здравствуйте, Анна!'),
        ('Анна-Мария', 'Здравствуйте, Анна-Мария!'),
        ("О'Брайен", "Здравствуйте, О'Брайен!"),
        ('Иван Петрович', 'Здравствуйте, Иван Петрович!'),
        ('Иван Петрович Сидоров', 'Здравствуйте, Иван Петрович Сидоров!'),
        ('Maria', 'Здравствуйте, Maria!'),
        ('李雷', 'Здравствуйте, 李雷!'),
        ('А' + 'а' * 39, 'Здравствуйте, А' + 'а' * 39 + '!'),
        ('Мария Петрова', 'Здравствуйте, Мария!'),
        ('Марина Иванова', 'Здравствуйте, Марина!'),
        ('Иван Шевченко', 'Здравствуйте, Иван!'),
        ('Петрова Мария', 'Здравствуйте, Петрова Мария!'),
        ('Иванов Петров', 'Здравствуйте, Иванов Петров!'),
        ('Ева Браун', 'Здравствуйте, Ева Браун!'),
        ('Ivan Petrov', 'Здравствуйте, Ivan Petrov!'),
        ('анна', NEUTRAL),
        ('ИВАН ПЕТРОВ', NEUTRAL),
        ('Ян', 'Здравствуйте, Ян!'),
        ('Анна 2', NEUTRAL),
        ('user123', NEUTRAL),
        ('anna@mail.ru', NEUTRAL),
        ('anna.petrova', NEUTRAL),
        ('<script>', NEUTRAL),
        ('Анна\nИван', NEUTRAL),
        ('Анна\tИван', NEUTRAL),
        ('Анна!', NEUTRAL),
        ('', NEUTRAL),
        ('   ', NEUTRAL),
        (None, NEUTRAL),
        ('Я', NEUTRAL),
        ('А' * 41, NEUTRAL),
        ('Иван Петрович Сидоров Младший', NEUTRAL),
    ],
)
def test_safe_greeting(name: str | None, expected: str) -> None:
    assert ret.safe_greeting(name) == expected


def test_return_news_is_a_product_type_with_its_own_template_version_and_outside_reports() -> None:
    assert 'return_news' in get_args(journal.EmailType)
    assert 'return_news' not in journal.OBSERVED_EMAIL_TYPES and len(journal.OBSERVED_EMAIL_TYPES) == 6


# --- gating ---------------------------------------------------------------------------------------------------------


def test_allows_return_news_only_with_active_campaign_and_normal_gates(monkeypatch: pytest.MonkeyPatch) -> None:
    config = queue_config(pilot_user_ids=frozenset({'1'}))
    assert not config.allows('1', 'return_news')  # campaign not configured
    monkeypatch.setenv(ENV_KEY, KEY)
    assert not config.allows('1', 'return_news')  # no cutoff
    monkeypatch.setenv(ENV_BEFORE, '1800000000')
    assert config.allows('1', 'return_news') and config.allows('2', 'return_news')  # release flags are irrelevant
    assert not queue_config(dry_run=True).allows('1', 'return_news')
    assert not queue_config(enabled=False).allows('1', 'return_news')
    pilot = queue_config(pilot_only=True, pilot_user_ids=frozenset({'1'}))
    assert pilot.allows('1', 'return_news') and not pilot.allows('2', 'return_news')
    assert not queue_config(pilot_only=True).allows('1', 'return_news')
    monkeypatch.setenv(ENV_KEY, 'not valid!')
    assert not config.allows('1', 'return_news')


def test_campaign_does_not_open_the_existing_release_types(monkeypatch: pytest.MonkeyPatch) -> None:
    enable(monkeypatch)
    config = queue_config(release_a=False, release_b=False)
    for kind in journal.OBSERVED_EMAIL_TYPES:
        assert not config.allows('1', kind)
    assert queue_config(release_a=True).allows('1', 'welcome')
    assert not queue_config(release_a=True).allows('1', 'topup_credited')


# --- candidates and control group -----------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_audience_filters_and_job_shape(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    before = enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'ok-old')
    await add_user(database, 'ok-edge', created_at=before - 1)
    await add_user(database, 'at-cutoff', created_at=before)
    await add_user(database, 'newer', created_at=before + 1)
    await add_user(database, 'unsubscribed', subscribed=False)
    await add_user(database, 'no-preference', subscribed=None)
    await add_user(database, 'unverified', verified=False)
    await add_user(database, 'admin', role='admin')
    await add_user(database, 'pending-role', role='pending')
    await add_user(database, 'inactive', active=False)
    await add_user(database, 'bounced')
    async with database() as session:
        prefs.record_event(
            session, 'bounced', prefs.email_fingerprint('person-bounced@airis.you'), 'hard_bounce', 'test', now
        )
        await session.commit()

    assert await scenarios.reconcile_email_candidates(queue_config()) == 2
    rows = await return_rows(database)
    assert set(rows) == {'ok-old', 'ok-edge'}
    for row in rows.values():
        assert (row.category, row.template_version, row.scenario_key) == ('product', 'return_v1', KEY)
        assert (row.status, row.reason, row.due_at, row.expires_at) == ('pending', None, now, now + 14 * DAY)


@pytest.mark.asyncio
async def test_nothing_changes_without_campaign_settings(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_user(database, 'old')
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    monkeypatch.setenv(ENV_KEY, KEY)  # key alone is not enough
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    monkeypatch.delenv(ENV_KEY)
    monkeypatch.setenv(ENV_BEFORE, str(int(time.time())))  # cutoff alone is not enough
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    assert await return_rows(database) == {}
    # The queue itself being off creates nothing even with the campaign configured.
    enable(monkeypatch)
    assert await scenarios.reconcile_email_candidates(queue_config(enabled=False)) == 0
    assert await return_rows(database) == {}


@pytest.mark.asyncio
async def test_holdout_rows_are_durable_suppressed_and_never_claimed(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch, percent=50)
    ids = [f'u{number:02}' for number in range(40)]
    for user_id in ids:
        await add_user(database, user_id)
    held = {user_id for user_id in ids if ret.in_holdout(KEY, user_id, 50)}
    assert held and held != set(ids)

    # Two instances/restarts must agree on the same split.
    assert await scenarios.reconcile_email_candidates(queue_config()) == 40
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    rows = await return_rows(database)
    assert set(rows) == set(ids)
    for user_id, row in rows.items():
        if user_id in held:
            assert (row.status, row.reason, row.attempts, row.claim_id) == ('suppressed', 'holdout', 0, None)
            assert row.retryable is False and row.submitted_at is None
        else:
            assert (row.status, row.reason) == ('pending', None)

    claimed: set[str] = set()
    while (job := await journal.claim_email(int(time.time()))) is not None:
        claimed.add(job.user_id)
    assert claimed == set(ids) - held
    # Even the admin retry path cannot revive a control row.
    assert not await journal.requeue_email(rows[next(iter(held))].id, int(time.time()))
    assert {user_id: row.status for user_id, row in (await return_rows(database)).items() if user_id in held} == {
        user_id: 'suppressed' for user_id in held
    }


@pytest.mark.asyncio
async def test_second_pass_creates_nothing_and_a_new_key_is_a_new_campaign(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    for user_id in ['a', 'b', 'c']:
        await add_user(database, user_id)
    assert await scenarios.reconcile_email_candidates(queue_config()) == 3
    first = {user_id: row.id for user_id, row in (await return_rows(database)).items()}
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    assert {user_id: row.id for user_id, row in (await return_rows(database)).items()} == first
    # A later subscriber who was not in the first pass is picked up exactly once.
    await add_user(database, 'late')
    assert await scenarios.reconcile_email_candidates(queue_config()) == 1
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    assert set(await return_rows(database)) == {'a', 'b', 'c', 'late'}
    # Withdrawing consent cancels the waiting job and nothing is recreated afterwards.
    await prefs.set_product_preference('a', False, 'settings')
    assert await scenarios.reconcile_email_candidates(queue_config()) == 0
    row = (await return_rows(database))['a']
    assert (row.status, row.reason) == ('suppressed', 'consent')


@pytest.mark.asyncio
async def test_dry_run_counts_without_rows_and_pages_with_a_cursor(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch, percent=50)
    base = int(time.time()) - 90 * DAY
    for number in range(5):
        await add_user(database, f'p{number}', created_at=base + number)
    assert await scenarios.reconcile_email_candidates(queue_config(dry_run=True)) == 5
    assert await return_rows(database) == {}
    campaign = ret.ReturnCampaign.from_env()
    seen = 0
    cursor: ret.Cursor = (0, '')
    async with database() as session:
        for expected_count, expected_wrapped in [(2, False), (2, False), (1, True)]:
            planned, cursor = await ret.reconcile_return_news(
                session, queue_config(dry_run=True), campaign, int(time.time()), 2, cursor
            )
            seen += planned
            assert planned == expected_count and (cursor == (0, '')) == expected_wrapped
        assert seen == 5
    assert await return_rows(database) == {}


@pytest.mark.asyncio
async def test_pilot_only_limits_the_audience(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    for user_id in ['pilot', 'other', 'third']:
        await add_user(database, user_id)
    assert await scenarios.reconcile_email_candidates(queue_config(pilot_only=True)) == 0
    assert (
        await scenarios.reconcile_email_candidates(queue_config(pilot_only=True, pilot_user_ids=frozenset({'pilot'})))
        == 1
    )
    assert set(await return_rows(database)) == {'pilot'}
    # Opening the audience later reaches everyone else but never repeats the pilot recipient.
    assert await scenarios.reconcile_email_candidates(queue_config(pilot_only=False)) == 2
    assert set(await return_rows(database)) == {'pilot', 'other', 'third'}


@pytest.mark.asyncio
async def test_observation_scope_disables_the_campaign(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    await add_user(database, 'old')
    async with database() as session:
        result = await ret.reconcile_return_news(
            session, queue_config(observation_scope_id='scope-1'), ret.ReturnCampaign.from_env(), int(time.time()), 100
        )
        await session.commit()
    assert result == (0, (0, ''))
    assert await return_rows(database) == {}


# --- send-time decision ---------------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_recent_activity_suppresses_but_old_activity_is_ready(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'recent', last_active_at=now - 3 * DAY)
    await add_user(database, 'edge', last_active_at=now - 7 * DAY)
    await add_user(database, 'quiet', last_active_at=now - 8 * DAY)
    assert await decide(database, 'recent') == scenarios.ScenarioDecision('activation')
    assert await decide(database, 'edge') == scenarios.ScenarioDecision()
    assert await decide(database, 'quiet') == scenarios.ScenarioDecision()


@pytest.mark.asyncio
async def test_switched_off_or_different_campaign_defers_and_expiry_still_wins(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'u')
    assert await decide(database, 'u') == scenarios.ScenarioDecision()
    monkeypatch.setenv(ENV_KEY, 'another-campaign')
    assert await decide(database, 'u') == scenarios.ScenarioDecision('release_disabled', now + 300)
    monkeypatch.setenv(ENV_KEY, KEY)
    monkeypatch.setenv(ENV_BEFORE, '0')
    assert await decide(database, 'u') == scenarios.ScenarioDecision('release_disabled', now + 300)
    monkeypatch.delenv(ENV_KEY)
    assert await decide(database, 'u') == scenarios.ScenarioDecision('release_disabled', now + 300)
    enable(monkeypatch)
    job = await job_view(database, 'u')
    async with database() as session:
        user = await session.get(User, 'u')
        late = now + 14 * DAY
        assert await scenarios.scenario_decision(session, user, job, late) == scenarios.ScenarioDecision('expired')


@pytest.mark.asyncio
async def test_worker_suppresses_recently_active_and_defers_a_changed_campaign(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'recent', last_active_at=now - DAY, created_at=now - 100 * DAY - 1)
    await add_user(database, 'quiet')
    assert await scenarios.reconcile_email_candidates(queue_config()) == 2
    recent_job = await journal.claim_email(now)
    quiet_job = await journal.claim_email(now)
    assert {recent_job.user_id, quiet_job.user_id} == {'recent', 'quiet'}
    by_user = {recent_job.user_id: recent_job, quiet_job.user_id: quiet_job}

    assert await worker.prepare_email(by_user['recent'], queue_config()) is None
    async with database() as session:
        row = await session.get(journal.EmailDelivery, by_user['recent'].id)
        assert (row.status, row.reason) == ('suppressed', 'activation')

    monkeypatch.setenv(ENV_KEY, 'another-campaign')
    assert await worker.prepare_email(by_user['quiet'], queue_config()) is None
    async with database() as session:
        row = await session.get(journal.EmailDelivery, by_user['quiet'].id)
        assert (row.status, row.reason, row.due_at, row.claim_id) == ('pending', 'release_disabled', now + 300, None)

    monkeypatch.setenv(ENV_KEY, KEY)
    claimed = await journal.claim_email(now + 300)
    recipient = await worker.prepare_email(claimed, queue_config())
    assert recipient is not None and recipient.email == 'person-quiet@airis.you'
    assert recipient.context['segment'] == 'new' and recipient.context['greeting'] == 'Здравствуйте, Анна!'
    assert recipient.context['subject'] == 'С чего начать в AIRIS: три готовые задачи'


# --- message context ------------------------------------------------------------------------------------------------


def utm(segment: str) -> str:
    return f'https://chat.airis.you/?utm_source=airis&utm_medium=email&utm_campaign={KEY}&utm_content=return_{segment}'


@pytest.mark.asyncio
async def test_new_segment_context(database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch) -> None:
    enable(monkeypatch)
    await add_user(database, 'u')
    context = await context_for(database, 'u')
    assert context == {
        'segment': 'new',
        'subject': 'С чего начать в AIRIS: три готовые задачи',
        'balance': '',
        'balance_until': '',
        'chat_url': utm('new'),
    }
    assert all(isinstance(value, str) for value in context.values())


@pytest.mark.asyncio
@pytest.mark.parametrize('fact', ['usage_event', 'task_success', 'small_balance'])
async def test_tried_segment_context(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch, fact: str
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'u')
    async with database() as session:
        if fact == 'usage_event':
            session.add(
                UsageEvent(
                    id='e1', user_id='u', wallet_id='w', request_id='r', model_id='m', modality='text', created_at=now
                )
            )
        elif fact == 'task_success':
            session.add(
                TaskSuccess(
                    user_id='u', operation_id='op', kind='foreground_chat', source='saved_chat', completed_at=now
                )
            )
        else:
            session.add(
                Wallet(id='w', user_id='u', currency='RUB', balance_topup_kopeks=4999, created_at=now, updated_at=now)
            )
            session.add(
                TaskSuccess(
                    user_id='u', operation_id='op', kind='foreground_chat', source='saved_chat', completed_at=now
                )
            )
        await session.commit()
    context = await context_for(database, 'u')
    assert context == {
        'segment': 'tried',
        'subject': 'Что изменилось в AIRIS',
        'balance': '',
        'balance_until': '',
        'chat_url': utm('tried'),
    }


@pytest.mark.asyncio
async def test_balance_segment_context_amount_and_date(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    fixed_now = int(datetime(2026, 12, 11, 9, 0, tzinfo=timezone.utc).timestamp())
    monkeypatch.setattr(time, 'time', lambda: fixed_now)
    enable(monkeypatch)
    now = fixed_now
    expires = int(datetime(2027, 4, 17, 12, 0, tzinfo=timezone.utc).timestamp())
    await add_user(database, 'u')
    async with database() as session:
        session.add(
            Wallet(
                id='w',
                user_id='u',
                currency='RUB',
                balance_topup_kopeks=41299,
                topup_expires_at=expires,
                created_at=now,
                updated_at=now,
            )
        )
        # Money wins over a history of use.
        session.add(
            UsageEvent(
                id='e1', user_id='u', wallet_id='w', request_id='r', model_id='m', modality='text', created_at=now
            )
        )
        await session.commit()
    context = await context_for(database, 'u')
    assert context['segment'] == 'balance' and context['balance'] == '412'  # whole rubles, never rounded up
    assert context['subject'] == 'На вашем балансе в AIRIS 412 ₽'
    assert context['chat_url'] == utm('balance')
    assert context['balance_until'] == '17 апреля 2027 года'
    # Dates are shown in Moscow time (UTC+3): late evening UTC is already the next calendar day there.
    assert (
        ret.russian_date(int(datetime(2027, 4, 17, 21, 30, tzinfo=timezone.utc).timestamp())) == '18 апреля 2027 года'
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'kopeks,expires_in,segment,balance,until',
    [
        (5000, None, 'balance', '50', ''),
        (5099, None, 'balance', '50', ''),
        (4999, None, 'new', '', ''),
        (123456, None, 'balance', '1234', ''),
        (41299, -DAY, 'new', '', ''),  # an expired top-up is already gone
    ],
)
async def test_balance_thresholds_and_expired_topup(
    database: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    kopeks: int,
    expires_in: int | None,
    segment: str,
    balance: str,
    until: str,
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'u')
    async with database() as session:
        session.add(
            Wallet(
                id='w',
                user_id='u',
                currency='RUB',
                balance_topup_kopeks=kopeks,
                topup_expires_at=None if expires_in is None else now + expires_in,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    context = await context_for(database, 'u')
    assert (context['segment'], context['balance'], context['balance_until']) == (segment, balance, until)
    assert context['chat_url'] == utm(segment)
    expected_subject = f'На вашем балансе в AIRIS {balance} ₽' if segment == 'balance' else context['subject']
    assert context['subject'] == expected_subject


def test_russian_dates_use_genitive_months() -> None:
    months = [
        'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
        'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
    ]  # fmt: skip
    for number, month in enumerate(months, start=1):
        stamp = int(datetime(2027, number, 5, 12, 0, tzinfo=timezone.utc).timestamp())
        assert ret.russian_date(stamp) == f'5 {month} 2027 года'


@pytest.mark.asyncio
async def test_onboarding_context_adds_greeting_to_every_type_and_campaign_data_only_to_return_news(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    await add_user(database, 'u', name='Анна')
    await add_user(database, 'junk', name='anna@mail.ru 123')
    async with database() as session:
        for user_id in ['u', 'junk']:
            user = await session.get(User, user_id)
            for kind in ['welcome', 'activation_24h', 'paid_value_72h', 'feedback_14d']:
                await journal.enqueue_email(session, user_id, kind, 'onboarding_v1', now, now + DAY)
            await journal.enqueue_email(session, user_id, 'return_news', KEY, now, now + DAY)
            await session.commit()
            for kind in ['welcome', 'activation_24h', 'paid_value_72h', 'feedback_14d', 'return_news']:
                row = await session.scalar(
                    select(journal.EmailDelivery).where(
                        journal.EmailDelivery.user_id == user_id, journal.EmailDelivery.type == kind
                    )
                )
                context = await onboarding_context(
                    session, user, journal.DeliveryView.model_validate(row), 'https://chat.airis.you'
                )
                assert context['greeting'] == ('Здравствуйте, Анна!' if user_id == 'u' else NEUTRAL)
                assert ('chat_url' in context and 'segment' in context) == (kind == 'return_news')
                if kind == 'return_news':
                    assert context['chat_url'] == utm('new')  # exactly one set of campaign labels
                    assert context['chat_url'].count('utm_source') == 1
                    assert context['subject'] and 'balance' in context and 'balance_until' in context
                else:
                    assert context['dashboard_url'].endswith(f'utm_campaign=onboarding_v1&utm_content={kind}')


@pytest.mark.asyncio
async def test_pilot_run_and_funded_accounts_are_never_put_in_the_control_group(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch, percent=50)
    ids = [f'u{number:02}' for number in range(40)]
    held = [user_id for user_id in ids if ret.in_holdout(KEY, user_id, 50)]
    pilot, funded, plain = held[0], held[1], held[2]
    now = int(time.time())
    for user_id in (pilot, funded, plain):
        await add_user(database, user_id)
    async with database() as session:
        session.add(
            Wallet(id='w', user_id=funded, currency='RUB', balance_topup_kopeks=5000, created_at=now, updated_at=now)
        )
        await session.commit()

    # The pilot address would be in the control group by hash; a pilot run still mails it.
    assert (
        await scenarios.reconcile_email_candidates(queue_config(pilot_only=True, pilot_user_ids=frozenset({pilot})))
        == 1
    )
    assert await scenarios.reconcile_email_candidates(queue_config(pilot_only=False)) == 2
    rows = await return_rows(database)
    assert (rows[pilot].status, rows[pilot].reason) == ('pending', None)
    assert (rows[funded].status, rows[funded].reason) == ('pending', None)
    assert (rows[plain].status, rows[plain].reason) == ('suppressed', 'holdout')


@pytest.mark.asyncio
async def test_pilot_run_ignores_recent_activity(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    await add_user(database, 'recent', last_active_at=int(time.time()) - DAY)
    assert await decide(database, 'recent') == scenarios.ScenarioDecision('activation')
    monkeypatch.setenv('AIRIS_EMAIL_PILOT_ONLY', 'true')
    assert await decide(database, 'recent') == scenarios.ScenarioDecision()


@pytest.mark.asyncio
async def test_start_time_plans_rows_now_but_keeps_them_unclaimed_until_then(
    database: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(monkeypatch)
    now = int(time.time())
    start = now + 12 * 3600
    monkeypatch.setenv('AIRIS_EMAIL_RETURN_SEND_AT', str(start))
    await add_user(database, 'u')
    assert await scenarios.reconcile_email_candidates(queue_config()) == 1
    row = (await return_rows(database))['u']
    assert (row.status, row.due_at, row.expires_at) == ('pending', start, start + 14 * DAY)
    assert await journal.claim_email(start - 1) is None
    assert (await journal.claim_email(start)).user_id == 'u'


@pytest.mark.parametrize(('raw', 'expected'), [('', 0), ('0', 0), ('-5', 0), ('soon', 0), ('1800000000', 1800000000)])
def test_start_time_setting(monkeypatch: pytest.MonkeyPatch, raw: str, expected: int) -> None:
    monkeypatch.setenv('AIRIS_EMAIL_RETURN_SEND_AT', raw)
    assert ret.ReturnCampaign.from_env().send_at == expected
