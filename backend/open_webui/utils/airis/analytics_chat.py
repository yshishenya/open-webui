"""Server-observed chat outcomes for the consent-bound funnel.

The browser can lose a reply (closed tab, network switch), so the server reports
the outcome it already knows. Nothing here carries prompt text, reply text, error
messages, emails or payment identifiers: only an outcome class and a reason code
from a fixed vocabulary leave the chat path. Analytics failures never affect chat.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable

from open_webui.internal.db import get_async_db_context
from open_webui.models.analytics import AnalyticsIdentity
from open_webui.models.task_success import SuccessCheckpoint
from open_webui.utils.airis.task_error_payload import _BILLING_BLOCK_ERROR_CODES
from sqlalchemy import select

log = logging.getLogger(__name__)

ANALYTICS_TIMEOUT_SECONDS = 3
FIRST_RESPONSE = 'first_response_received'
CHAT_MILESTONES = frozenset(
    {
        'request_accepted',
        'request_queued',
        'response_started',
        'response_shown',
    }
)
Property = str | int | bool


def classify_failure(
    ws_error: dict[str, object] | None, connection_closed: bool = False
) -> tuple[str, dict[str, Property]]:
    """Map an error to an outcome event and a fixed-vocabulary reason; never copy error text."""
    detail = ws_error.get('detail') if ws_error else None
    code = detail.get('error') if isinstance(detail, dict) else None
    if isinstance(code, str) and code in _BILLING_BLOCK_ERROR_CODES:
        properties: dict[str, Property] = {'reason': code}
        status_code = ws_error.get('status_code') if ws_error else None
        if isinstance(status_code, int):
            properties['status_code'] = status_code
        return 'request_blocked', properties
    return 'response_failed', {'reason': 'connection_closed' if connection_closed else 'error'}


async def record_response_completed(user_id: str, checkpoint: SuccessCheckpoint) -> bool:
    """A completed, visible foreground reply is the user's first result (once per account)."""
    from open_webui.utils.airis.analytics import enabled_at, record_account_event

    if enabled_at() <= 0:
        return False
    # Cheap unlocked read: every later reply stops here without taking the identity lock.
    async with get_async_db_context() as db:
        lifetime = await db.scalar(
            select(AnalyticsIdentity.lifetime).where(
                AnalyticsIdentity.user_id == user_id, AnalyticsIdentity.consent.is_(True)
            )
        )
    if lifetime is None or FIRST_RESPONSE in lifetime:
        return False
    return await record_account_event(
        user_id,
        FIRST_RESPONSE,
        FIRST_RESPONSE,
        {'origin': 'server', 'source': checkpoint['source']},
        occurred_at=checkpoint['completed_at'],
    )


async def record_chat_failure(
    user_id: str,
    metadata: dict[str, object],
    ws_error: dict[str, object] | None,
    connection_closed: bool = False,
) -> bool:
    """One event per operation: a repeated failure of the same request is not a new one."""
    from open_webui.utils.airis.analytics import enabled_at, record_account_event
    from open_webui.utils.airis.task_success import foreground

    if enabled_at() <= 0 or not foreground(metadata):
        return False
    name, properties = classify_failure(ws_error, connection_closed)
    return await record_account_event(
        user_id, name, f'{name}:{metadata["airis_operation_id"]}', properties, occurred_at=int(time.time())
    )


async def record_chat_milestone(
    user_id: str,
    metadata: dict[str, object],
    event_name: str,
    occurred_at: int | None = None,
) -> bool:
    """Record one content-free server milestone for a foreground operation."""
    from open_webui.utils.airis.analytics import enabled_at, record_account_event
    from open_webui.utils.airis.task_success import foreground

    if event_name not in CHAT_MILESTONES or enabled_at() <= 0 or not foreground(metadata):
        return False
    operation_id = metadata.get('airis_operation_id')
    if not isinstance(operation_id, str) or not operation_id:
        return False
    return await record_account_event(
        user_id,
        event_name,
        f'{event_name}:{operation_id}',
        {'origin': 'server'},
        occurred_at=occurred_at or int(time.time()),
    )


async def _guarded(outcome: Awaitable[bool], what: str) -> None:
    try:
        await asyncio.wait_for(outcome, ANALYTICS_TIMEOUT_SECONDS)
    except Exception as error:  # CancelledError is a BaseException and still propagates.
        log.warning('Chat outcome analytics failed outcome=%s error_type=%s', what, type(error).__name__)


async def safely_record_response_completed(user_id: str, checkpoint: SuccessCheckpoint) -> None:
    await _guarded(record_response_completed(user_id, checkpoint), 'completed')


async def safely_record_chat_failure(
    user_id: str,
    metadata: dict[str, object],
    ws_error: dict[str, object] | None,
    connection_closed: bool = False,
) -> None:
    await _guarded(record_chat_failure(user_id, metadata, ws_error, connection_closed), 'failure')


async def safely_record_chat_milestone(
    user_id: str,
    metadata: dict[str, object],
    event_name: str,
) -> None:
    await _guarded(record_chat_milestone(user_id, metadata, event_name), event_name)
