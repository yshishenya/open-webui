"""Read-only reconciliation of ledger money, analytics events and Metrica delivery.

The ledger is the only source of revenue. A Metrica goal or an analytics event is
evidence of measurement, never proof of money. The report names every gap by cause
instead of hiding it in a rate, and never exposes user ids, emails or payment ids.
"""

from collections import Counter
from collections.abc import Iterator

from open_webui.internal.db import get_async_db_context
from open_webui.models.analytics import AnalyticsDelivery, AnalyticsEvent, AnalyticsIdentity
from open_webui.utils.airis.analytics import destinations, enabled_at
from open_webui.utils.airis.billing_reporting_facts import payment_table
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute
from sqlalchemy.sql import Select
from sqlalchemy.sql.elements import ColumnElement

CHUNK = 500
# Metrica states that still move on their own versus ones that need a human.
METRICA_IN_FLIGHT = {'pending', 'uploaded', 'uncertain'}
METRICA_STUCK = {'unmatched', 'failed', 'no_client_id', 'suppressed', 'no_delivery'}


def chunks(values: set[str]) -> Iterator[list[str]]:
    ordered = sorted(values)
    for index in range(0, len(ordered), CHUNK):
        yield ordered[index : index + CHUNK]


async def select_in(
    db: AsyncSession, column: ColumnElement | InstrumentedAttribute, values: set[str], query: Select
) -> list[tuple[object, ...]]:
    """Run a query once per bounded chunk so large sets never exceed driver limits."""
    rows: list[tuple[object, ...]] = []
    for part in chunks(values):
        rows.extend(tuple(row) for row in (await db.execute(query.where(column.in_(part)))).all())
    return rows


def analytics_status(credited_at: int, identity: tuple[str, bool, int] | None, cutoff: int, recorded: bool) -> str:
    """Why a credited payment has, or lacks, its analytics event."""
    if identity is None:
        return 'no_identity'
    _, consent, granted_at = identity
    if not consent:
        return 'no_consent'
    if recorded:
        return 'recorded'
    if cutoff <= 0 or credited_at < max(cutoff, granted_at):
        return 'before_cutoff'
    return 'missing'


def metrica_state(deliveries: dict[str, str], event_id: str) -> str:
    return deliveries.get(event_id, 'no_delivery')


async def revenue_reconciliation(start: int, end: int, now: int) -> dict[str, object]:
    cutoff = enabled_at()
    table = payment_table()
    genuine = or_(table.c.is_test.is_(None), table.c.is_test.is_(False))
    credited = and_(table.c.kind == 'topup', table.c.credit_status == 'credited', genuine)
    async with get_async_db_context() as db:
        payments = (
            await db.execute(
                select(table.c.id, table.c.user_id, table.c.currency, table.c.amount_kopeks, table.c.credited_at).where(
                    credited, table.c.credited_at >= start, table.c.credited_at < end
                )
            )
        ).all()
        first_credit = dict(
            (
                await db.execute(
                    select(table.c.user_id, func.min(table.c.credited_at)).where(credited).group_by(table.c.user_id)
                )
            ).all()
        )
        user_ids = {str(row.user_id) for row in payments}
        identities = {
            str(user_id): (str(identity_id), bool(consent), int(granted_at))
            for identity_id, user_id, consent, granted_at in await select_in(
                db,
                AnalyticsIdentity.user_id,
                user_ids,
                select(
                    AnalyticsIdentity.id,
                    AnalyticsIdentity.user_id,
                    AnalyticsIdentity.consent,
                    AnalyticsIdentity.granted_at,
                ),
            )
        }
        payment_events = {
            f'{identities[str(row.user_id)][0]}:payment_confirmed:{row.id}': str(row.id)
            for row in payments
            if str(row.user_id) in identities
        }
        # A user's first purchase belongs to this window only if no earlier credit exists at all.
        first_in_window = {str(uid): int(stamp) for uid, stamp in first_credit.items() if start <= int(stamp) < end}
        first_events = {
            f'{identities[uid][0]}:first_payment_confirmed': uid for uid in first_in_window if uid in identities
        }
        wanted = set(payment_events) | set(first_events)
        recorded = {str(row[0]) for row in await select_in(db, AnalyticsEvent.id, wanted, select(AnalyticsEvent.id))}
        deliveries = {
            str(event_id): str(state)
            for event_id, state in await select_in(
                db,
                AnalyticsDelivery.event_id,
                wanted,
                select(AnalyticsDelivery.event_id, AnalyticsDelivery.state).where(
                    AnalyticsDelivery.destination == 'metrica'
                ),
            )
        }
        window_events = (
            await db.execute(
                select(AnalyticsEvent.properties).where(
                    AnalyticsEvent.event_name == 'payment_confirmed',
                    AnalyticsEvent.occurred_at >= start,
                    AnalyticsEvent.occurred_at < end,
                )
            )
        ).all()
        event_payment_ids = {str(row[0].get('payment_id')) for row in window_events if row[0].get('payment_id')}
        known = {
            str(row[0])
            for row in await select_in(db, table.c.id, event_payment_ids, select(table.c.id).where(credited))
        }

    ledger: dict[str, dict[str, int]] = {}
    for row in payments:
        bucket = ledger.setdefault(str(row.currency), {'payments': 0, 'kopeks': 0})
        bucket['payments'] += 1
        bucket['kopeks'] += int(row.amount_kopeks)

    status: Counter[str] = Counter()
    metrica: Counter[str] = Counter()
    for row in payments:
        identity = identities.get(str(row.user_id))
        event_id = f'{identity[0]}:payment_confirmed:{row.id}' if identity else ''
        outcome = analytics_status(int(row.credited_at), identity, cutoff, event_id in recorded)
        status[outcome] += 1
        if outcome == 'recorded':
            metrica[metrica_state(deliveries, event_id)] += 1

    first_status: Counter[str] = Counter()
    first_metrica: Counter[str] = Counter()
    for event_id, user_id in first_events.items():
        outcome = analytics_status(first_in_window[user_id], identities[user_id], cutoff, event_id in recorded)
        first_status[outcome] += 1
        if outcome == 'recorded':
            first_metrica[metrica_state(deliveries, event_id)] += 1
    if len(first_in_window) > len(first_events):
        first_status['no_identity'] = len(first_in_window) - len(first_events)

    orphans = len(event_payment_ids - known)

    def summarize(counts: Counter[str]) -> dict[str, int]:
        return {key: counts[key] for key in sorted(counts)}

    metrica_total = sum(metrica.values())
    return {
        'start': start,
        'end': end,
        'generated_at': now,
        'source_of_truth': 'billing_ledger',
        'ledger': ledger,
        'analytics': summarize(status),
        'metrica': {
            'configured': 'metrica' in destinations(),
            'events': metrica_total,
            'delivered': metrica['delivered'],
            'in_flight': sum(count for state, count in metrica.items() if state in METRICA_IN_FLIGHT),
            'stuck': sum(count for state, count in metrica.items() if state in METRICA_STUCK),
            'by_state': summarize(metrica),
        },
        'first_payment': {
            'ledger': sum(first_status.values()),
            'analytics': summarize(first_status),
            'metrica': summarize(first_metrica),
        },
        'events_without_ledger': orphans,
        'consistent': status['missing'] == 0 and first_status['missing'] == 0 and orphans == 0,
        'limitations': [
            'Ledger rows are authoritative; analytics and Metrica never prove money.',
            'no_identity, no_consent and before_cutoff are expected gaps, not defects: no consent or a purchase before rollout.',
            'missing means an eligible purchase has no event; the repair sweep should create it.',
            'Metrica needs a ClientID: no_client_id and no_delivery cannot reach a goal.',
            'A Metrica goal is a client-linked count of eligible events, not a revenue total.',
        ],
    }
