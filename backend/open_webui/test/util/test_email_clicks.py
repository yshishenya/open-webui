"""Visits from AIRIS email links: recognising them, storing one per person and email, and the sent/came report."""

import time
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import Response
from open_webui.internal.db import Base
from open_webui.models import email_delivery as journal
from open_webui.models.analytics import (
    AnalyticsBinding,
    AnalyticsDelivery,
    AnalyticsEvent,
    AnalyticsIdentity,
)
from open_webui.models.users import User
from open_webui.routers import airis_analytics as router
from open_webui.routers.airis import email_delivery as routes
from open_webui.utils.airis.email_clicks import (
    EMAIL_VISIT,
    EmailClickReport,
    EmailClickRow,
    email_click_report,
    email_touch,
    record_email_visit,
)
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

Factory = async_sessionmaker[AsyncSession]
DAY = 86400
CAMPAIGN = 'return-2026-12'
USERS = ['user-a', 'user-b', 'user-c', 'user-d']


@pytest_asyncio.fixture
async def database(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Factory]:
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "clicks.db"}')
    tables = [
        User.__table__,
        AnalyticsIdentity.__table__,
        AnalyticsBinding.__table__,
        AnalyticsEvent.__table__,
        AnalyticsDelivery.__table__,
        journal.EmailDelivery.__table__,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(lambda sync: Base.metadata.create_all(sync, tables=tables))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        for user_id in USERS:
            db.add(User(id=user_id, name='Fixture', email=f'{user_id}@example.com'))
        await db.commit()

    @asynccontextmanager
    async def context() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    monkeypatch.setattr(router, 'get_async_db_context', context)
    monkeypatch.setattr(routes, 'get_async_db_context', context)
    monkeypatch.setenv('AIRIS_ANALYTICS_ENABLED_AT', '1')
    # No outbound analytics destinations: only the local event rows matter here.
    for name in ('AIRIS_POSTHOG_KEY', 'AIRIS_POSTHOG_HOST', 'AIRIS_METRICA_OAUTH_TOKEN', 'AIRIS_METRICA_COUNTER_ID'):
        monkeypatch.delenv(name, raising=False)
    yield factory
    await engine.dispose()


def account(user_id: str = 'user-a') -> SimpleNamespace:
    # created_at=1 keeps the signup_completed event out of the picture.
    return SimpleNamespace(id=user_id, created_at=1)


def context_form(
    anonymous: uuid.UUID,
    *,
    content: str | None = 'return_new',
    source: str = 'airis',
    medium: str = 'email',
    at: int | None = None,
    consent: str = 'granted',
) -> router.ContextForm:
    touch = router.Touch(
        occurred_at=int(time.time()) if at is None else at,
        utm_source=source,
        utm_medium=medium,
        utm_campaign=CAMPAIGN,
        utm_content=content,
    )
    return router.ContextForm(consent=consent, anonymous_id=anonymous, last_touch=touch)  # type: ignore[arg-type]


async def stored_visits(factory: Factory) -> list[AnalyticsEvent]:
    async with factory() as db:
        found = await db.scalars(select(AnalyticsEvent).where(AnalyticsEvent.event_name == EMAIL_VISIT))
        return list(found.all())


def contents(events: list[AnalyticsEvent]) -> list[str]:
    return sorted(event.properties['utm_content'] for event in events)


# --- email_touch -----------------------------------------------------------------------------------------------------


def touch(**changes: object) -> dict[str, object]:
    values: dict[str, object] = {
        'utm_source': 'airis',
        'utm_medium': 'email',
        'utm_campaign': CAMPAIGN,
        'utm_content': 'return_new',
        'occurred_at': 1,
    }
    values.update(changes)
    return {key: value for key, value in values.items() if value is not ...}


def test_email_touch_returns_campaign_and_content() -> None:
    assert email_touch(touch()) == (CAMPAIGN, 'return_new')
    assert email_touch(touch(utm_campaign='a' * 64, utm_content='B_2-c')) == ('a' * 64, 'B_2-c')


@pytest.mark.parametrize(
    'changes',
    [
        {'utm_source': 'yandex'},
        {'utm_source': ...},
        {'utm_medium': 'cpc'},
        {'utm_medium': ...},
        {'utm_campaign': ...},
        {'utm_campaign': None},
        {'utm_campaign': ''},
        {'utm_content': ...},
        {'utm_content': None},
        {'utm_content': ''},
        {'utm_campaign': 12},
        {'utm_campaign': 'a b'},
        {'utm_campaign': 'return.2026'},
        {'utm_campaign': 'return\n'},
        {'utm_content': 'return/new'},
        {'utm_content': 'возврат'},
        {'utm_campaign': 'a' * 65},
        {'utm_content': 'a' * 65},
    ],
)
def test_email_touch_rejects_foreign_or_malformed_touch(changes: dict[str, object]) -> None:
    assert email_touch(touch(**changes)) is None


# --- record_email_visit through /analytics/context -------------------------------------------------------------------


@pytest.mark.asyncio
async def test_anonymous_email_visit_is_stored_once(database: Factory) -> None:
    anonymous = uuid.uuid4()
    result = await router.set_context(context_form(anonymous), None)
    events = await stored_visits(database)
    assert len(events) == 1
    assert events[0].identity_id == result.analytics_user_id
    assert events[0].properties == {'utm_campaign': CAMPAIGN, 'utm_content': 'return_new'}


@pytest.mark.asyncio
async def test_same_context_twice_keeps_one_event(database: Factory) -> None:
    anonymous = uuid.uuid4()
    await router.set_context(context_form(anonymous), None)
    await router.set_context(context_form(anonymous), None)
    assert len(await stored_visits(database)) == 1


@pytest.mark.asyncio
async def test_second_email_touch_adds_a_second_event(database: Factory) -> None:
    anonymous = uuid.uuid4()
    now = int(time.time())
    await router.set_context(context_form(anonymous, content='return_new', at=now - 100), None)
    await router.set_context(context_form(anonymous, content='return_tried', at=now - 50), None)
    events = await stored_visits(database)
    assert contents(events) == ['return_new', 'return_tried']
    assert len({event.identity_id for event in events}) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(('source', 'medium'), [('yandex', 'cpc'), ('airis', 'cpc'), ('newsletter', 'email')])
async def test_other_sources_leave_no_email_visit(database: Factory, source: str, medium: str) -> None:
    await router.set_context(context_form(uuid.uuid4(), source=source, medium=medium), None)
    assert await stored_visits(database) == []


@pytest.mark.asyncio
async def test_existing_account_gets_the_visit_on_its_own_identity(database: Factory) -> None:
    now = int(time.time())
    old_touch: dict[str, object] = {'utm_source': 'yandex', 'utm_medium': 'cpc', 'occurred_at': now - 20 * DAY}
    async with database() as db:
        db.add(
            AnalyticsIdentity(
                id='account-identity',
                anonymous_id=str(uuid.uuid4()),
                user_id='user-a',
                consent=True,
                granted_at=now - 30 * DAY,
                first_touch=old_touch,
                last_touch=old_touch,
                lifetime={},
            )
        )
        await db.commit()

    result = await router.set_context(context_form(uuid.uuid4()), account())

    assert result.analytics_user_id == 'account-identity'
    events = await stored_visits(database)
    assert [(event.identity_id, event.properties['utm_content']) for event in events] == [
        ('account-identity', 'return_new')
    ]
    async with database() as db:
        identity = await db.get(AnalyticsIdentity, 'account-identity')
    assert identity is not None and identity.user_id == 'user-a'
    assert identity.first_touch['utm_source'] == 'yandex'
    assert identity.last_touch['utm_source'] == 'airis'


@pytest.mark.asyncio
async def test_merge_into_account_leaves_one_visit(database: Factory) -> None:
    clicked, other_device = uuid.uuid4(), uuid.uuid4()
    anonymous_result = await router.set_context(context_form(clicked), None)
    account_result = await router.set_context(
        router.ContextForm(consent='granted', anonymous_id=other_device), account()
    )
    assert anonymous_result.analytics_user_id != account_result.analytics_user_id

    # The same browser now signs in; the page reports the same email touch again.
    merged = await router.set_context(context_form(clicked), account())

    assert merged.analytics_user_id == account_result.analytics_user_id
    events = await stored_visits(database)
    assert [(event.identity_id, event.properties['utm_content']) for event in events] == [
        (account_result.analytics_user_id, 'return_new')
    ]
    async with database() as db:
        assert await db.get(AnalyticsIdentity, anonymous_result.analytics_user_id) is None


@pytest.mark.asyncio
async def test_merge_keeps_one_visit_when_both_identities_recorded_it(database: Factory) -> None:
    phone, laptop = uuid.uuid4(), uuid.uuid4()
    await router.set_context(context_form(phone), account())
    await router.set_context(context_form(laptop), None)

    await router.set_context(context_form(laptop), account())

    assert len(await stored_visits(database)) == 1


@pytest.mark.asyncio
async def test_denying_consent_removes_the_visit(database: Factory) -> None:
    anonymous = uuid.uuid4()
    await router.set_context(context_form(anonymous), None)
    assert len(await stored_visits(database)) == 1

    await router.set_context(context_form(anonymous, consent='denied'), None)

    assert await stored_visits(database) == []


# --- email_click_report ----------------------------------------------------------------------------------------------


async def deliver(
    factory: Factory,
    user_id: str,
    email_type: journal.EmailType,
    key: str,
    accepted_at: int | None,
    status: str = 'accepted',
) -> None:
    async with factory() as db:
        now = int(time.time())
        job = await journal.enqueue_email(db, user_id, email_type, key, now, now + DAY)
        assert job is not None
        await db.execute(
            update(journal.EmailDelivery)
            .where(journal.EmailDelivery.id == job)
            .values(status=status, accepted_at=accepted_at)
        )
        await db.commit()


async def visit(factory: Factory, name: str, user_id: str | None, campaign: str, content: str, at: int) -> None:
    """One browser identity opens AIRIS from an email link at a chosen time."""
    async with factory() as db:
        identity = await db.get(AnalyticsIdentity, name)
        if identity is None:
            identity = AnalyticsIdentity(
                id=name,
                anonymous_id=f'browser-{name}',
                user_id=user_id,
                consent=True,
                granted_at=1,
                first_touch={},
                last_touch={},
                lifetime={},
            )
            db.add(identity)
            await db.flush()
        identity.last_touch = touch(utm_campaign=campaign, utm_content=content, occurred_at=at)
        assert await record_email_visit(db, identity, int(time.time()))
        await db.commit()


async def build_report(factory: Factory) -> EmailClickReport:
    async with factory() as db:
        return await email_click_report(db, int(time.time()) + 5)


def row(
    campaign: str,
    email: str,
    content: str | None,
    sent: int | None,
    recipients: int,
    other_accounts: int = 0,
    anonymous: int = 0,
) -> EmailClickRow:
    return EmailClickRow(
        campaign=campaign,
        email=email,
        content=content,
        sent=sent,
        recipients=recipients,
        other_accounts=other_accounts,
        anonymous=anonymous,
    )


@pytest.mark.asyncio
async def test_report_counts_recipients_other_accounts_and_anonymous(database: Factory) -> None:
    now = int(time.time())
    sent_at, clicked_at = now - 3600, now - 1800
    for user_id in ('user-a', 'user-b', 'user-c'):
        await deliver(database, user_id, 'return_news', CAMPAIGN, sent_at)
    await deliver(database, 'user-a', 'welcome', 'welcome', sent_at)
    await visit(database, 'id-a', 'user-a', CAMPAIGN, 'return_new', clicked_at)
    await visit(database, 'id-b', 'user-b', CAMPAIGN, 'return_tried', clicked_at)
    await visit(database, 'id-d', 'user-d', CAMPAIGN, 'return_new', clicked_at)
    await visit(database, 'id-anonymous', None, CAMPAIGN, 'return_new', clicked_at)
    await visit(database, 'id-a', 'user-a', 'onboarding_v1', 'welcome', clicked_at)

    report = await build_report(database)

    rows = {(item.campaign, item.email, item.content): item for item in report.rows}
    assert len(rows) == len(report.rows)
    assert rows == {
        (CAMPAIGN, 'return_news', None): row(CAMPAIGN, 'return_news', None, 3, 2, 1, 1),
        (CAMPAIGN, 'return_news', 'return_new'): row(CAMPAIGN, 'return_news', 'return_new', None, 1, 1, 1),
        (CAMPAIGN, 'return_news', 'return_tried'): row(CAMPAIGN, 'return_news', 'return_tried', None, 1),
        ('onboarding_v1', 'welcome', None): row('onboarding_v1', 'welcome', None, 1, 1),
    }
    assert report.limitations


@pytest.mark.asyncio
async def test_visit_before_acceptance_is_not_a_recipient(database: Factory) -> None:
    now = int(time.time())
    await deliver(database, 'user-a', 'return_news', CAMPAIGN, now - 1800)
    await visit(database, 'id-a', 'user-a', CAMPAIGN, 'return_new', now - 3600)

    report = await build_report(database)

    rows = {(item.email, item.content): item for item in report.rows}
    assert rows[('return_news', None)] == row(CAMPAIGN, 'return_news', None, 1, 0, 1)
    assert rows[('return_news', 'return_new')] == row(CAMPAIGN, 'return_news', 'return_new', None, 0, 1)


@pytest.mark.asyncio
async def test_suppressed_holdout_is_not_counted_as_sent(database: Factory) -> None:
    now = int(time.time())
    await deliver(database, 'user-a', 'return_news', CAMPAIGN, now - 3600)
    await deliver(database, 'user-b', 'return_news', CAMPAIGN, None, status='suppressed')
    await visit(database, 'id-b', 'user-b', CAMPAIGN, 'return_new', now - 1800)

    report = await build_report(database)

    total = next(item for item in report.rows if item.content is None)
    # The holdout user did not get the mail, so a visit of theirs is not a recipient visit.
    assert total == row(CAMPAIGN, 'return_news', None, 1, 0, 1)


@pytest.mark.asyncio
async def test_empty_database_gives_empty_report(database: Factory) -> None:
    report = await build_report(database)
    assert report.rows == []
    assert report.limitations


@pytest.mark.asyncio
async def test_context_visit_counts_for_an_accepted_recipient(database: Factory) -> None:
    await deliver(database, 'user-a', 'return_news', CAMPAIGN, int(time.time()) - 3600)

    await router.set_context(context_form(uuid.uuid4()), account())

    report = await build_report(database)
    assert {(item.content, item.sent, item.recipients) for item in report.rows} == {
        (None, 1, 1),
        ('return_new', None, 1),
    }


# --- admin route -----------------------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_clicks_route_returns_report_without_caching(database: Factory) -> None:
    now = int(time.time())
    await deliver(database, 'user-a', 'return_news', CAMPAIGN, now - 3600)
    await visit(database, 'id-a', 'user-a', CAMPAIGN, 'return_new', now - 1800)
    response = Response()

    report = await routes.email_clicks(response, SimpleNamespace(id='admin', role='admin'))  # type: ignore[arg-type]

    assert response.headers['Cache-Control'] == 'no-store'
    assert isinstance(report, EmailClickReport)
    total = next(item for item in report.rows if item.content is None)
    assert total == row(CAMPAIGN, 'return_news', None, 1, 1)
    assert report.limitations
