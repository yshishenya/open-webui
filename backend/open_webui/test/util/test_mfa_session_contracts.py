"""MFA policy changes must invalidate browser sessions without authorizing challenges."""

from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from open_webui.models.auths import AuthModel, Auths, MfaData
from open_webui.models.users import UserModel
from open_webui.utils import auth, mfa
from sqlalchemy.exc import SQLAlchemyError


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('claims', 'factor', 'valid'),
    [
        ({'typ': 'session'}, MfaData(secret='encrypted'), False),
        ({'typ': 'session', 'mfa_verified': True}, None, False),
        ({'typ': 'session', 'mfa_verified': True}, MfaData(secret='encrypted', reset_required=True), False),
        ({'typ': 'session', 'mfa_verified': True}, MfaData(secret='encrypted'), True),
        ({'typ': 'enroll', 'mfa_verified': True}, MfaData(secret='encrypted'), False),
        ({'typ': 'automation'}, None, True),
        ({'typ': 'subagent'}, None, True),
        ({'typ': 'automation', 'session_stamp': 'revoked'}, None, False),
        ({'typ': 'session', 'mfa_verified': True, 'session_stamp': 'revoked'}, MfaData(secret='encrypted'), False),
    ],
)
async def test_mfa_session_token_validation(
    monkeypatch: pytest.MonkeyPatch, claims: dict[str, str | bool], factor: MfaData | None, valid: bool
) -> None:
    credential = AuthModel(id='user', email='user@example.com', password='hash', session_stamp='current', mfa=factor)
    user = UserModel.model_construct(id='user')
    monkeypatch.setattr(Auths, 'get_auth_user_session', AsyncMock(return_value=(credential, user, None)))
    monkeypatch.setattr(mfa, 'get_mfa_config', AsyncMock(return_value=mfa.MfaConfigForm(ENABLE_MFA=True)))
    token = {'id': 'user', 'session_stamp': 'current', 'auth_method': 'password', **claims}
    assert await auth.is_valid_token(token) is valid


@pytest.mark.asyncio
@pytest.mark.parametrize('error_status', [401, 503])
async def test_credential_failure_cannot_fall_back_to_redis_acceptance(
    monkeypatch: pytest.MonkeyPatch, error_status: int
) -> None:
    lookup = AsyncMock(return_value=(None, None, None))
    if error_status == 503:
        lookup.side_effect = SQLAlchemyError()
    monkeypatch.setattr(Auths, 'get_auth_user_session', lookup)
    redis = AsyncMock()
    with pytest.raises(HTTPException) as error:
        await auth.is_valid_token({'id': 'disabled', 'session_stamp': 'current'}, redis)
    assert error.value.status_code == error_status
    redis.get.assert_not_awaited()
