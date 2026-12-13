"""Server-observed chat outcomes: once per fact, consent-bound, content-free."""

import asyncio
import time
import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from open_webui.internal.db import Base
from open_webui.models import chat_messages
from open_webui.models import task_success as task_success_model
from open_webui.models.analytics import (
    AnalyticsBinding,
    AnalyticsDelivery,
    AnalyticsEvent,
    AnalyticsIdentity,
)
from open_webui.models.chats import Chat
from open_webui.models.users import User
from open_webui.routers import airis_analytics as router
from open_webui.utils.airis import analytics as core
from open_webui.utils.airis import analytics_chat as chat_outcomes
from open_webui.utils.airis.task_error_payload import build_task_ws_error_payload
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

RunCase = Callable[[async_sessionmaker[AsyncSession]], Awaitable[None]]
USER = SimpleNamespace(id='financial-account', created_at=1)
FOREGROUND = {'airis_operation_id': 'operation-1', 'session_id': 'session-1'}


@pytest.fixture
def run_case(monkeypatch: pytest.MonkeyPatch) -> Callable[[RunCase], None]:
    def run(test: RunCase) -> None:
        async def execute() -> None:
            engine = create_async_engine('sqlite+aiosqlite:///:memory:')
            tables = [
                User.__table__,
                AnalyticsIdentity.__table__,
                AnalyticsBinding.__table__,
                AnalyticsEvent.__table__,
                AnalyticsDelivery.__table__,
                Chat.__table__,
                chat_messages.ChatMessage.__table__,
                task_success_model.TaskSuccess.__table__,
            ]
            async with engine.begin() as conn:
                await conn.run_sync(lambda sync: Base.metadata.create_all(sync, tables=tables))
            factory = async_sessionmaker(engine, expire_on_commit=False)
            async with factory() as db:
                db.add(User(id=USER.id, name='Fixture', email='fixture@example.com'))
                await db.commit()

            @asynccontextmanager
            async def context(db: AsyncSession | None = None):
                if db is not None:
                    yield db
                else:
                    async with factory() as session:
                        yield session

            for module in (router, core, chat_outcomes, task_success_model, chat_messages):
                monkeypatch.setattr(module, 'get_async_db_context', context)
            monkeypatch.setenv('AIRIS_ANALYTICS_ENABLED_AT', '1')
            await test(factory)
            await engine.dispose()

        asyncio.run(execute())

    return run


def checkpoint(operation: str = 'operation-1') -> dict[str, object]:
    return {
        'operation_id': operation,
        'kind': 'foreground_chat',
        'completed_at': int(time.time()),
        'source': 'saved_chat',
    }


async def grant(consent: str = 'granted') -> uuid.UUID:
    anonymous = uuid.uuid4()
    await router.set_context(router.ContextForm(consent=consent, anonymous_id=anonymous), USER)
    return anonymous


async def events(factory: async_sessionmaker[AsyncSession], name: str | None = None) -> list[AnalyticsEvent]:
    async with factory() as db:
        query = select(AnalyticsEvent).order_by(AnalyticsEvent.occurred_at, AnalyticsEvent.id)
        if name:
            query = query.where(AnalyticsEvent.event_name == name)
        return list((await db.execute(query)).scalars())


def test_first_server_response_is_recorded_once_and_content_free(run_case):
    async def case(factory):
        await grant()
        assert await chat_outcomes.record_response_completed(USER.id, checkpoint('operation-1'))
        assert not await chat_outcomes.record_response_completed(USER.id, checkpoint('operation-2'))
        recorded = await events(factory, 'first_response_received')
        assert len(recorded) == 1
        assert recorded[0].properties == {'origin': 'server', 'source': 'saved_chat'}

    run_case(case)


def test_server_chat_milestones_are_content_free_and_idempotent(run_case):
    async def case(factory):
        await grant()
        metadata = {**FOREGROUND, 'user_message': {'content': 'private prompt'}}
        names = ['request_accepted', 'request_queued', 'response_started', 'response_shown']
        for name in names:
            assert await chat_outcomes.record_chat_milestone(USER.id, metadata, name)
            assert not await chat_outcomes.record_chat_milestone(USER.id, metadata, name)
        recorded = await events(factory)
        milestones = [event for event in recorded if event.event_name in names]
        assert {event.event_name for event in milestones} == set(names)
        assert len(milestones) == len(names)
        assert all(event.properties == {'origin': 'server'} for event in milestones)
        assert 'private prompt' not in repr(milestones)

    run_case(case)


def test_server_chat_milestones_require_foreground_consent_and_known_name(run_case):
    async def case(factory):
        assert not await chat_outcomes.record_chat_milestone(USER.id, FOREGROUND, 'request_accepted')
        await grant('denied')
        assert not await chat_outcomes.record_chat_milestone(USER.id, FOREGROUND, 'request_accepted')
        await grant('granted')
        assert not await chat_outcomes.record_chat_milestone(
            USER.id, {**FOREGROUND, 'internal': True}, 'request_accepted'
        )
        assert not await chat_outcomes.record_chat_milestone(USER.id, FOREGROUND, 'unknown')
        assert await events(factory) == []

    run_case(case)


def test_later_replies_and_unconsented_users_never_take_the_identity_lock(run_case, monkeypatch):
    calls: list[str] = []
    real = core.record_account_event

    async def spy(user_id, name, *args, **kwargs):
        calls.append(name)
        return await real(user_id, name, *args, **kwargs)

    monkeypatch.setattr(core, 'record_account_event', spy)

    async def case(factory):
        await grant('denied')
        await chat_outcomes.record_response_completed(USER.id, checkpoint())
        assert calls == []  # no consent: not even a locking write is attempted
        await grant('granted')
        await chat_outcomes.record_response_completed(USER.id, checkpoint('operation-1'))
        await chat_outcomes.record_response_completed(USER.id, checkpoint('operation-2'))
        await chat_outcomes.record_response_completed(USER.id, checkpoint('operation-3'))
        assert calls == ['first_response_received']  # only the first reply writes

    run_case(case)


def test_browser_copy_of_first_response_is_deduplicated_after_server_event(run_case):
    async def case(factory):
        anonymous = await grant()
        await chat_outcomes.record_response_completed(USER.id, checkpoint())
        # The browser reports the same fact afterwards: accepted=False, no second row.
        reply = await router.ingest_event(
            router.EventForm(
                anonymous_id=anonymous, event_id=uuid.uuid4(), event_name='first_response_received', has_content=True
            ),
            USER,
        )
        assert reply.accepted is False
        assert len(await events(factory, 'first_response_received')) == 1

    run_case(case)


def test_no_consent_or_disabled_analytics_records_nothing(run_case, monkeypatch):
    async def case(factory):
        await grant('denied')
        assert not await chat_outcomes.record_response_completed(USER.id, checkpoint())
        assert not await chat_outcomes.record_chat_failure(USER.id, FOREGROUND, None)
        await grant('granted')
        monkeypatch.setenv('AIRIS_ANALYTICS_ENABLED_AT', '0')
        assert not await chat_outcomes.record_response_completed(USER.id, checkpoint())
        assert not await chat_outcomes.record_chat_failure(USER.id, FOREGROUND, None)
        outcomes = {'first_response_received', 'request_blocked', 'response_failed'}
        assert [e for e in await events(factory) if e.event_name in outcomes] == []

    run_case(case)


@pytest.mark.parametrize('code', ['insufficient_funds', 'daily_cap_exceeded', 'max_reply_cost_exceeded'])
def test_billing_block_is_one_request_blocked_event_per_operation(run_case, code):
    async def case(factory):
        await grant()
        ws_error = build_task_ws_error_payload(HTTPException(402, detail={'error': code, 'required_kopeks': 99}))
        assert await chat_outcomes.record_chat_failure(USER.id, FOREGROUND, ws_error)
        assert not await chat_outcomes.record_chat_failure(USER.id, FOREGROUND, ws_error)  # retry, same operation
        assert await chat_outcomes.record_chat_failure(
            USER.id, {**FOREGROUND, 'airis_operation_id': 'operation-2'}, ws_error
        )
        blocked = await events(factory, 'request_blocked')
        assert len(blocked) == 2
        # Only the fixed reason and status leave the chat path; no amounts, text or ids.
        assert blocked[0].properties == {'reason': code, 'status_code': 402}
        assert await events(factory, 'response_failed') == []

    run_case(case)


@pytest.mark.parametrize(('closed', 'reason'), [(False, 'error'), (True, 'connection_closed')])
def test_other_failures_never_copy_error_text(run_case, closed, reason):
    async def case(factory):
        await grant()
        secret = 'Traceback: sk-live-secret prompt: my private question'
        assert await chat_outcomes.record_chat_failure(USER.id, FOREGROUND, {'content': secret}, closed)
        failed = await events(factory, 'response_failed')
        assert [e.properties for e in failed] == [{'reason': reason}]
        assert secret not in repr(failed[0].properties)

    run_case(case)


@pytest.mark.parametrize(
    'metadata',
    [
        {},
        {'airis_operation_id': 'op', 'session_id': 'automation:daily'},
        {'airis_operation_id': 'op', 'session_id': 'subagent:1'},
        {'airis_operation_id': 'op', 'internal': True},
    ],
)
def test_background_work_is_not_a_user_outcome(run_case, metadata):
    async def case(factory):
        await grant()
        assert not await chat_outcomes.record_chat_failure(USER.id, metadata, None)
        assert await events(factory, 'response_failed') == []

    run_case(case)


def test_record_success_emits_after_the_checkpoint_is_stored(run_case, monkeypatch):
    stored: list[str] = []

    async def fake_insert(user_id, proof, db=None, *, message_row_id=None):
        stored.append(proof['operation_id'])

    monkeypatch.setattr(task_success_model, 'insert_success', fake_insert)

    async def case(factory):
        await grant()
        assert await task_success_model.record_success(USER.id, checkpoint('operation-1'))
        assert stored == ['operation-1']
        assert len(await events(factory, 'first_response_received')) == 1

    run_case(case)


def test_analytics_failure_never_fails_the_success_write(run_case, monkeypatch):
    async def fake_insert(user_id, proof, db=None, *, message_row_id=None):
        return None

    async def broken(*_args, **_kwargs):
        raise RuntimeError('analytics database unavailable')

    monkeypatch.setattr(task_success_model, 'insert_success', fake_insert)
    monkeypatch.setattr(chat_outcomes, 'record_response_completed', broken)

    async def case(factory):
        await grant()
        assert await task_success_model.record_success(USER.id, checkpoint()) is True

    run_case(case)


def browser_report(anonymous: uuid.UUID):
    return router.ingest_event(
        router.EventForm(
            anonymous_id=anonymous, event_id=uuid.uuid4(), event_name='first_response_received', has_content=True
        ),
        USER,
    )


@pytest.mark.parametrize(
    'order',
    [
        'bs',  # the browser saw the reply first, the server record follows
        'sb',  # the browser was offline, the server record came first
        'bbss',
        'ssbb',
        'bsbs',
        'sbsb',
    ],
)
def test_server_and_browser_reports_make_exactly_one_first_response(run_case, order):
    async def case(factory):
        anonymous = await grant()
        for index, step in enumerate(order):
            if step == 's':
                await chat_outcomes.record_response_completed(USER.id, checkpoint(f'operation-{index}'))
            else:
                await browser_report(anonymous)
        assert len(await events(factory, 'first_response_received')) == 1

    run_case(case)


def test_reply_finished_while_the_browser_was_away_is_reported_by_the_server_once(run_case, monkeypatch):
    """Closed tab or network switch: the server wrote the reply, the browser never reported it."""

    async def case(factory):
        await grant()
        async with factory() as db:
            db.add(Chat(id='chat', user_id=USER.id, chat={}, created_at=1, updated_at=1))
            await db.commit()
        await chat_messages.ChatMessages.upsert_message(
            'message', 'chat', USER.id, {'role': 'assistant', 'content': 'result'}, success_checkpoint=checkpoint()
        )
        real_insert = task_success_model.insert_success
        monkeypatch.setattr(
            task_success_model,
            'insert_success',
            lambda *_args, **_kwargs: (_ for _ in ()).throw(TimeoutError('database unavailable')),
        )
        real_sleep = asyncio.sleep

        async def no_backoff(_delay: float) -> None:
            await real_sleep(0)

        monkeypatch.setattr(task_success_model.asyncio, 'sleep', no_backoff)
        # The write is exhausted: nothing is reported yet and the saved checkpoint stays for the sweep.
        assert not await task_success_model.record_success(USER.id, checkpoint())
        assert await events(factory, 'first_response_received') == []

        monkeypatch.setattr(task_success_model, 'insert_success', real_insert)
        assert await task_success_model.reconcile_success() == 1
        assert await task_success_model.reconcile_success() == 0  # the checkpoint is consumed: nothing to repeat
        recorded = await events(factory, 'first_response_received')
        assert len(recorded) == 1
        assert recorded[0].properties['origin'] == 'server'

    run_case(case)
