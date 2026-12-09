from http.cookies import SimpleCookie
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock

import pytest
from fastapi import HTTPException, Request, Response


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('scheme', 'with_cookie', 'expected'),
    [('Bearer', True, 'header'), ('Basic', True, 'cookie'), (None, False, 'state')],
)
async def test_session_user_returns_the_selected_credential(
    monkeypatch: pytest.MonkeyPatch, scheme: str | None, with_cookie: bool, expected: str
) -> None:
    from open_webui.routers import auths

    user = auths.UserModel.model_construct(id='fixture', email='test@example.invalid', name='Test')
    tokens = {key: auths.create_token({'id': user.id, 'source': key}) for key in ('header', 'cookie', 'state')}
    headers = []
    if scheme:
        headers.append((b'authorization', f'{scheme} {tokens["header"]}'.encode()))
    if with_cookie:
        headers.append((b'cookie', f'token={tokens["cookie"]}'.encode()))
    request = Request({'type': 'http', 'headers': headers})
    request.state.token = SimpleNamespace(credentials=tokens['state'])
    response = Response()
    monkeypatch.setattr(auths.Config, 'get', AsyncMock(return_value={}))
    monkeypatch.setattr(auths, 'get_permissions', AsyncMock(return_value={}))
    result = await auths.get_session_user(request, response, user, None)
    cookie = SimpleCookie(response.headers['set-cookie'])['token']
    assert result['token'] == cookie.value == tokens[expected]
    assert cookie['httponly']


@pytest.mark.asyncio
async def test_session_cookie_belongs_to_verified_user() -> None:
    from open_webui.routers import auths

    token = auths.create_token({'id': 'first-user'})
    request = Request({'type': 'http', 'headers': [(b'cookie', f'token={token}'.encode())]})
    response = Response()
    with pytest.raises(HTTPException) as error:
        await auths.get_session_user(request, response, SimpleNamespace(id='another-user'), None)
    assert error.value.status_code == 401
    assert 'set-cookie' not in response.headers


@pytest.mark.asyncio
async def test_provider_error_body_stays_out_of_payment_logs(monkeypatch: pytest.MonkeyPatch) -> None:
    from open_webui.utils import yookassa

    body = '{"code":"private-provider-code","description":"private-provider-detail"}'
    response = SimpleNamespace(status=400, text=AsyncMock(return_value=body))
    session = MagicMock()
    session.request.return_value.__aenter__.return_value = response
    factory = MagicMock()
    factory.return_value.__aenter__.return_value = session
    logger = Mock()
    monkeypatch.setattr(yookassa.aiohttp, 'ClientSession', factory)
    monkeypatch.setattr(yookassa, 'log', logger)
    client = yookassa.YooKassaClient(yookassa.YooKassaConfig('fixture', 'fixture'))
    with pytest.raises(yookassa.YooKassaRequestError) as error:
        await client.get_payment('private-payment-id')
    assert error.value.status_code == 400
    assert error.value.error_code == 'private-provider-code'
    assert 'private-' not in repr(logger.mock_calls)


@pytest.mark.asyncio
async def test_mcp_exception_keeps_rpc_envelope_without_private_detail(monkeypatch: pytest.MonkeyPatch) -> None:
    import json

    from open_webui.routers import mcp

    client = AsyncMock()
    client.call_tool_raw.side_effect = RuntimeError('private-connector-detail')
    message = {'id': 9, 'method': 'tools/call', 'params': {'name': 'fixture'}}
    monkeypatch.setattr(mcp, 'read_message', AsyncMock(return_value=(message, None)))
    monkeypatch.setattr(mcp, 'connect', AsyncMock(return_value=(client, [{'name': 'fixture'}])))
    logger = Mock()
    monkeypatch.setattr(mcp, 'log', logger)
    response = await mcp.handle_server(Request({'type': 'http'}), 'fixture', SimpleNamespace())
    payload = json.loads(response.body)
    assert payload['id'] == 9 and payload['jsonrpc'] == '2.0'
    assert payload['result']['isError'] is True
    assert b'private-connector-detail' not in response.body
    assert 'private-connector-detail' not in repr(logger.mock_calls)
    client.disconnect.assert_awaited_once()
