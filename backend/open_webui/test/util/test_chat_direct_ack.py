from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import Request
from open_webui.routers import openai
from open_webui.utils.airis.direct_ack import DirectAckContext, coerce_direct_ack
from open_webui.utils.chat import generate_chat_completion


def test_coerce_direct_ack_accepts_dict() -> None:
    assert coerce_direct_ack({'status': True}, context=DirectAckContext(request_id='r', channel='c')) == {
        'status': True
    }


@pytest.mark.parametrize('value', [None, '', 'oops', 0, 1, [], [1], object()])
def test_coerce_direct_ack_rejects_non_dict(value: object) -> None:
    with pytest.raises(Exception):
        coerce_direct_ack(value, context=DirectAckContext(request_id='r', channel='c'))


@pytest.mark.asyncio
async def test_disconnected_tether_with_null_metadata_has_safe_error(monkeypatch: pytest.MonkeyPatch) -> None:
    request = Request({'type': 'http', 'app': SimpleNamespace(state=SimpleNamespace(MODELS={}))})
    user = SimpleNamespace(id='offline-tether-user', role='user')
    lookup = AsyncMock(return_value=[])
    monkeypatch.setattr(openai, 'get_tether_connections', lookup)
    payload = {'model': 'missing-local-model', 'metadata': None}

    with pytest.raises(Exception, match='^Model not found$'):
        await generate_chat_completion(request, payload, user)

    lookup.assert_awaited_once_with(user.id, 'openai')
    assert payload['metadata'] == {}
