"""Reconciliation names every gap between ledger money, analytics events and Metrica."""

import asyncio
import json
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager

import pytest
from open_webui.models.analytics import AnalyticsDelivery, AnalyticsEvent, AnalyticsIdentity
from open_webui.models.analytics_refunds import AnalyticsRefund
from open_webui.models.billing import LedgerEntry, Payment
from open_webui.models.billing_models import Transaction
from open_webui.models.users import User
from open_webui.utils.airis import analytics_reconciliation as reconciliation
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

Case = Callable[[async_sessionmaker[AsyncSession]], Awaitable[None]]
START, END = 100, 10_000


@pytest.fixture
def run_case(monkeypatch: pytest.MonkeyPatch) -> Callable[[Case], None]:
    def run(test: Case) -> None:
        async def execute() -> None:
            engine = create_async_engine('sqlite+aiosqlite:///:memory:')
            tables = [
                User.__table__,
                AnalyticsIdentity.__table__,
                AnalyticsEvent.__table__,
                AnalyticsDelivery.__table__,
                Payment.__table__,
                Transaction.__table__,
                LedgerEntry.__table__,
                AnalyticsRefund.__table__,
            ]
            async with engine.begin() as conn:
                for table in tables:
                    await conn.run_sync(table.create)
            factory = async_sessionmaker(engine, expire_on_commit=False)

            @asynccontextmanager
            async def context():
                async with factory() as db:
                    yield db

            monkeypatch.setattr(reconciliation, 'get_async_db_context', context)
            monkeypatch.setenv('AIRIS_ANALYTICS_ENABLED_AT', '100')
            monkeypatch.delenv('AIRIS_POSTHOG_KEY', raising=False)
            monkeypatch.setenv('AIRIS_METRICA_OAUTH_TOKEN', 'token')
            monkeypatch.setenv('AIRIS_METRICA_COUNTER_ID', '1234')
            await test(factory)
            await engine.dispose()

        asyncio.run(execute())

    return run


def add_user(
    db: AsyncSession, name: str, *, identity: bool = True, consent: bool = True, granted_at: int = 150
) -> None:
    db.add(User(id=f'user-secret-{name}', name=name, created_at=1))
    if identity:
        db.add(
            AnalyticsIdentity(
                id=f'identity-{name}',
                anonymous_id=f'anon-{name}',
                user_id=f'user-secret-{name}',
                consent=consent,
                granted_at=granted_at,
                first_touch={},
                last_touch={},
            )
        )


def add_payment(
    db: AsyncSession, name: str, number: int, credited_at: int, amount: int = 50_000, test: bool = False
) -> str:
    payment_id = f'pay-secret-{name}-{number}'
    user_id = f'user-secret-{name}'
    db.add(
        Payment(
            id=payment_id,
            provider='yookassa',
            provider_payment_id=f'provider-{name}-{number}',
            status='succeeded',
            kind='topup',
            amount_kopeks=amount,
            currency='RUB',
            user_id=user_id,
            wallet_id=f'wallet-{name}',
            created_at=credited_at - 1,
            updated_at=credited_at,
            raw_payload_json={'test': True} if test else {},
        )
    )
    db.add(
        LedgerEntry(
            id=f'ledger-{name}-{number}',
            user_id=user_id,
            wallet_id=f'wallet-{name}',
            currency='RUB',
            type='topup',
            amount_kopeks=amount,
            balance_included_after=0,
            balance_topup_after=amount,
            reference_id=f'provider-{name}-{number}',
            reference_type='payment',
            created_at=credited_at,
        )
    )
    return payment_id


def add_event(
    db: AsyncSession, name: str, event: str, key: str, occurred_at: int, state: str | None, **properties: object
) -> None:
    event_id = f'identity-{name}:{key}'
    db.add(
        AnalyticsEvent(
            id=event_id,
            identity_id=f'identity-{name}',
            event_name=event,
            occurred_at=occurred_at,
            properties=properties,
        )
    )
    if state:
        db.add(
            AnalyticsDelivery(
                id=f'delivery-{event_id}',
                event_id=event_id,
                destination='metrica',
                state=state,
                attempts=0,
                available_at=0,
            )
        )


def test_every_gap_is_named_and_money_comes_only_from_the_ledger(run_case):
    async def case(factory):
        async with factory() as db:
            for name in ['one', 'two', 'three', 'five', 'six', 'eight']:
                add_user(db, name, consent=name != 'five')
            add_user(db, 'four', identity=False)
            # one: first purchase, fully measured and delivered.
            p = add_payment(db, 'one', 1, 300)
            add_event(db, 'one', 'payment_confirmed', f'payment_confirmed:{p}', 300, 'delivered', payment_id=p)
            add_event(db, 'one', 'first_payment_confirmed', 'first_payment_confirmed', 300, 'delivered', payment_id=p)
            # a verified test payment is not money
            add_payment(db, 'one', 2, 700, amount=999_999, test=True)
            # two: repeat buyer; first purchase predates the window; delivery still moving.
            add_payment(db, 'two', 0, 50)
            p = add_payment(db, 'two', 1, 400)
            add_event(db, 'two', 'payment_confirmed', f'payment_confirmed:{p}', 400, 'pending', payment_id=p)
            # three: eligible and consented but the event is missing: a real defect.
            add_payment(db, 'three', 1, 500)
            # four: no analytics identity at all. five: consent revoked.
            add_payment(db, 'four', 1, 600)
            add_payment(db, 'five', 1, 650)
            # six: purchase happened before this person granted consent.
            add_payment(db, 'six', 1, 120)
            # eight: recorded, but Metrica cannot link it (no ClientID).
            p = add_payment(db, 'eight', 1, 900)
            add_event(db, 'eight', 'payment_confirmed', f'payment_confirmed:{p}', 900, 'no_client_id', payment_id=p)
            add_event(db, 'eight', 'first_payment_confirmed', 'first_payment_confirmed', 900, None, payment_id=p)
            # an event whose payment is not a genuine credited purchase
            add_event(db, 'one', 'payment_confirmed', 'payment_confirmed:ghost', 800, None, payment_id='ghost')
            await db.commit()

        result = await reconciliation.revenue_reconciliation(START, END, 20_000)

        # 7 genuine credits: one, two, three, four, five, six, eight. The test payment and the pre-window credit are out.
        assert result['ledger'] == {'RUB': {'payments': 7, 'kopeks': 7 * 50_000}}
        assert result['analytics'] == {
            'before_cutoff': 1,
            'missing': 1,
            'no_consent': 1,
            'no_identity': 1,
            'recorded': 3,
        }
        assert result['metrica'] == {
            'configured': True,
            'events': 3,
            'delivered': 1,
            'in_flight': 1,
            'stuck': 1,
            'by_state': {'delivered': 1, 'no_client_id': 1, 'pending': 1},
        }
        # First purchases inside the window: one, three, four, five, six, eight ('two' bought earlier).
        assert result['first_payment'] == {
            'ledger': 6,
            'analytics': {'before_cutoff': 1, 'missing': 1, 'no_consent': 1, 'no_identity': 1, 'recorded': 2},
            'metrica': {'delivered': 1, 'no_delivery': 1},
        }
        assert result['events_without_ledger'] == 1
        assert result['consistent'] is False
        assert result['source_of_truth'] == 'billing_ledger'
        # Aggregates only: no user, payment or provider identifier may leave the report.
        assert 'secret' not in json.dumps(result)
        assert 'provider-' not in json.dumps(result)

    run_case(case)


def test_clean_books_are_consistent_and_expected_gaps_do_not_count_as_defects(run_case):
    async def case(factory):
        async with factory() as db:
            add_user(db, 'one')
            add_user(db, 'five', consent=False)
            add_user(db, 'four', identity=False)
            p = add_payment(db, 'one', 1, 300)
            add_event(db, 'one', 'payment_confirmed', f'payment_confirmed:{p}', 300, 'delivered', payment_id=p)
            add_event(db, 'one', 'first_payment_confirmed', 'first_payment_confirmed', 300, 'delivered', payment_id=p)
            add_payment(db, 'five', 1, 650)
            add_payment(db, 'four', 1, 600)
            await db.commit()

        result = await reconciliation.revenue_reconciliation(START, END, 20_000)
        assert result['analytics'] == {'no_consent': 1, 'no_identity': 1, 'recorded': 1}
        assert result['events_without_ledger'] == 0
        assert result['consistent'] is True

    run_case(case)


def test_empty_window_and_unconfigured_metrica(run_case, monkeypatch):
    async def case(factory):
        monkeypatch.delenv('AIRIS_METRICA_OAUTH_TOKEN')  # the fixture configures it just before the case runs
        result = await reconciliation.revenue_reconciliation(START, END, 20_000)
        assert result['ledger'] == {}
        assert result['analytics'] == {}
        assert result['metrica']['configured'] is False
        assert result['first_payment']['ledger'] == 0
        assert result['consistent'] is True

    run_case(case)


def test_chunked_lookups_cover_more_users_than_one_driver_batch(run_case, monkeypatch):
    monkeypatch.setattr(reconciliation, 'CHUNK', 2)

    async def case(factory):
        async with factory() as db:
            for index in range(5):
                name = f'u{index}'
                add_user(db, name)
                p = add_payment(db, name, 1, 300 + index)
                add_event(
                    db, name, 'payment_confirmed', f'payment_confirmed:{p}', 300 + index, 'delivered', payment_id=p
                )
                add_event(
                    db,
                    name,
                    'first_payment_confirmed',
                    'first_payment_confirmed',
                    300 + index,
                    'delivered',
                    payment_id=p,
                )
            await db.commit()

        result = await reconciliation.revenue_reconciliation(START, END, 20_000)
        assert result['analytics'] == {'recorded': 5}
        assert result['metrica']['delivered'] == 5
        assert result['first_payment']['analytics'] == {'recorded': 5}
        assert result['consistent'] is True

    run_case(case)


def test_endpoint_is_administrator_only_validated_and_never_cached(monkeypatch):
    from types import SimpleNamespace

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from open_webui.routers import airis_analytics_reports as reports

    async def fake(start: int, end: int, now: int) -> dict[str, object]:
        assert (start, end, now) == (100, 500, 1000)
        return {'consistent': True}

    app = FastAPI()
    app.include_router(reports.router, prefix='/api/v1/analytics')
    with TestClient(app) as client:
        assert client.get('/api/v1/analytics/revenue-reconciliation').status_code in {401, 403}

    monkeypatch.setattr(reports, 'revenue_reconciliation', fake)
    monkeypatch.setattr(reports.time, 'time', lambda: 1000)
    app.dependency_overrides[reports.get_admin_user] = lambda: SimpleNamespace(id='admin', role='admin')
    with TestClient(app) as client:
        response = client.get('/api/v1/analytics/revenue-reconciliation', params={'start': 100, 'end': 500})
        assert response.status_code == 200
        assert response.headers.get('Cache-Control') == 'no-store'
        assert response.json() == {'consistent': True}
        assert (
            client.get('/api/v1/analytics/revenue-reconciliation', params={'start': 500, 'end': 100}).status_code == 422
        )


@pytest.mark.parametrize('lost', ['payment_event', 'first_event'])
def test_a_single_missing_event_alone_makes_the_books_inconsistent(run_case, lost):
    async def case(factory):
        async with factory() as db:
            add_user(db, 'one')
            p = add_payment(db, 'one', 1, 300)
            if lost != 'payment_event':
                add_event(db, 'one', 'payment_confirmed', f'payment_confirmed:{p}', 300, 'delivered', payment_id=p)
            if lost != 'first_event':
                add_event(
                    db, 'one', 'first_payment_confirmed', 'first_payment_confirmed', 300, 'delivered', payment_id=p
                )
            await db.commit()

        result = await reconciliation.revenue_reconciliation(START, END, 20_000)
        assert result['events_without_ledger'] == 0
        assert result['consistent'] is False
        part = result['analytics'] if lost == 'payment_event' else result['first_payment']['analytics']
        assert part == {'missing': 1}

    run_case(case)
