"""Visits that arrive from an AIRIS email link, and the "sent / came" report built on them.

A link in a product email carries utm_source=airis, utm_medium=email, utm_campaign and utm_content.
The browser already reports that touch to /analytics/context; here it becomes one content-free
analytics event per person and email, so the visit survives later touches and existing accounts count.
"""

import re

from open_webui.models.analytics import AnalyticsDelivery, AnalyticsEvent, AnalyticsIdentity
from open_webui.models.email_delivery import EmailDelivery
from open_webui.utils.airis.analytics import add_event, enabled_at
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

EMAIL_VISIT = 'email_visit'
LABEL = re.compile(r'[A-Za-z0-9_-]{1,64}')
LIMITATIONS = (
    'A visit is counted when the browser opens AIRIS from an email link and analytics is not declined.',
    'One person is counted once per email, however many times the link was opened.',
    'A visit from a browser that never logs in is counted as anonymous and cannot be matched to a recipient.',
    'For return_news the number sent is known for the whole campaign, not for each segment.',
    'Visits are kept for 90 days.',
)


class EmailClickRow(BaseModel):
    campaign: str
    email: str
    content: str | None
    sent: int | None
    recipients: int
    other_accounts: int
    anonymous: int


class EmailClickReport(BaseModel):
    generated_at: int
    rows: list[EmailClickRow]
    limitations: list[str]


def email_touch(touch: dict[str, object]) -> tuple[str, str] | None:
    """Campaign and content of a touch that came from our own email, else None."""
    if touch.get('utm_source') != 'airis' or touch.get('utm_medium') != 'email':
        return None
    campaign, content = touch.get('utm_campaign'), touch.get('utm_content')
    if not isinstance(campaign, str) or not isinstance(content, str):
        return None
    if not LABEL.fullmatch(campaign) or not LABEL.fullmatch(content):
        return None
    return campaign, content


async def record_email_visit(db: AsyncSession, identity: AnalyticsIdentity, now: int) -> bool:
    """Store the current email touch once per identity and email; safe to call on every context update."""
    touch = identity.last_touch or {}
    found = email_touch(touch)
    if not found:
        return False
    campaign, content = found
    stored = (
        await db.scalars(
            select(AnalyticsEvent)
            .where(AnalyticsEvent.identity_id == identity.id, AnalyticsEvent.event_name == EMAIL_VISIT)
            .order_by(AnalyticsEvent.occurred_at, AnalyticsEvent.id)
        )
    ).all()
    seen: set[tuple[object, object]] = set()
    for event in stored:
        label = ((event.properties or {}).get('utm_campaign'), (event.properties or {}).get('utm_content'))
        if label in seen:
            # Two browsers of one person merged into one identity: keep the earliest visit only.
            await db.execute(delete(AnalyticsDelivery).where(AnalyticsDelivery.event_id == event.id))
            await db.delete(event)
        seen.add(label)
    if (campaign, content) in seen:
        return False
    clicked = touch.get('occurred_at')
    # The browser clock is not trusted beyond the window in which the event is accepted at all.
    occurred_at = min(now, max(clicked if isinstance(clicked, int) else now, identity.granted_at, enabled_at()))
    return await add_event(
        db,
        identity,
        EMAIL_VISIT,
        f'{EMAIL_VISIT}:{campaign}:{content}',
        {'utm_campaign': campaign, 'utm_content': content},
        occurred_at,
    )


def email_of(campaign: str, content: str) -> tuple[str, str]:
    """Delivery (type, key column value) behind a link: return mail is keyed by campaign, the rest by template."""
    return ('return_news', campaign) if content.startswith('return_') else (content, campaign)


async def email_click_report(db: AsyncSession, now: int) -> EmailClickReport:
    accepted: dict[tuple[str, str], dict[str, int]] = {}
    deliveries = await db.execute(
        select(
            EmailDelivery.type,
            EmailDelivery.template_version,
            EmailDelivery.scenario_key,
            EmailDelivery.user_id,
            EmailDelivery.accepted_at,
        ).where(EmailDelivery.status == 'accepted', EmailDelivery.user_id.is_not(None))
    )
    for kind, template, scenario, user_id, accepted_at in deliveries:
        key = (kind, scenario if kind == 'return_news' else template)
        users = accepted.setdefault(key, {})
        users[user_id] = min(users.get(user_id, accepted_at or 0), accepted_at or 0)

    visits = await db.execute(
        select(AnalyticsEvent.properties, AnalyticsEvent.occurred_at, AnalyticsIdentity.id, AnalyticsIdentity.user_id)
        .join(AnalyticsIdentity, AnalyticsIdentity.id == AnalyticsEvent.identity_id)
        .where(AnalyticsEvent.event_name == EMAIL_VISIT, AnalyticsEvent.occurred_at <= now)
    )
    # (campaign, email, content) -> three sets of people
    groups: dict[tuple[str, str, str], tuple[set[str], set[str], set[str]]] = {}
    for properties, occurred_at, identity_id, user_id in visits:
        found = email_touch({'utm_source': 'airis', 'utm_medium': 'email', **(properties or {})})
        if not found:
            continue
        campaign, content = found
        email, key = email_of(campaign, content)
        recipients, others, anonymous = groups.setdefault((campaign, email, content), (set(), set(), set()))
        sent_at = accepted.get((email, key), {}).get(user_id) if user_id else None
        if user_id is None:
            anonymous.add(identity_id)
        elif sent_at is not None and occurred_at >= sent_at:
            recipients.add(user_id)
        else:
            others.add(user_id)

    rows: list[EmailClickRow] = []
    for (email, key), users in sorted(accepted.items()):
        parts = {group: people for group, people in groups.items() if (group[1], group[0]) == (email, key)}
        whole = [set().union(*(people[index] for people in parts.values())) for index in range(3)]
        rows.append(
            EmailClickRow(
                campaign=key,
                email=email,
                content=None,
                sent=len(users),
                recipients=len(whole[0]),
                other_accounts=len(whole[1] - whole[0]),
                anonymous=len(whole[2]),
            )
        )
    for (campaign, email, content), people in sorted(groups.items()):
        # A per-content row adds something only for the segmented return mail or a link with no delivery behind it.
        if email != 'return_news' and (email, campaign) in accepted:
            continue
        rows.append(
            EmailClickRow(
                campaign=campaign,
                email=email,
                content=content,
                sent=None,
                recipients=len(people[0]),
                other_accounts=len(people[1]),
                anonymous=len(people[2]),
            )
        )
    return EmailClickReport(generated_at=now, rows=rows, limitations=list(LIMITATIONS))
