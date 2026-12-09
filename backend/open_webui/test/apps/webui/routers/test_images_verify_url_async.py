from __future__ import annotations

import asyncio

from _pytest.monkeypatch import MonkeyPatch
from aiohttp import RequestInfo
from multidict import CIMultiDict, CIMultiDictProxy
from open_webui.constants import ERROR_MESSAGES
from test.util.abstract_integration_test import AbstractPostgresTest
from test.util.mock_user import mock_webui_user
from yarl import URL


class _FakeResponse:
    def __init__(self, url: str, error: Exception | None) -> None:
        self.url = URL(url)
        self.ok = error is None
        self.status = 200 if self.ok else 502
        self.reason = 'OK' if self.ok else 'Bad Gateway'
        self.error = error
        self.headers = CIMultiDictProxy(CIMultiDict())
        self.request_info = RequestInfo(self.url, 'GET', self.headers, self.url)
        self.history = ()

    async def text(self) -> str:
        return str(self.error)

    async def json(self, *, content_type: str | None) -> dict | list:
        if self.url.path == '/object_info':
            return {'CheckpointLoaderSimple': {'input': {'required': {'ckpt_name': [['comfy-model']]}}}}
        return [{'title': 'auto-model', 'model_name': 'Auto Model'}]


class _FakeRequestContext:
    def __init__(self, response: _FakeResponse) -> None:
        self.response = response

    async def __aenter__(self) -> _FakeResponse:
        return self.response

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: object | None,
    ) -> None:
        return None


class _FakeSession:
    calls: list[dict[str, object]]
    response_error: Exception | None

    def get(
        self,
        *,
        url: str,
        headers: dict[str, str] | None = None,
        ssl: object = None,
    ) -> _FakeRequestContext:
        self.calls.append({'url': url, 'headers': headers})
        return _FakeRequestContext(_FakeResponse(url, self.response_error))


class TestImagesVerifyUrlAsync(AbstractPostgresTest):
    BASE_PATH = '/api/v1/images'

    def setup_method(self) -> None:
        super().setup_method()
        self._calls: list[dict[str, object]] = []

    def _patch_client(
        self,
        monkeypatch: MonkeyPatch,
        *,
        error: Exception | None = None,
    ) -> None:
        import open_webui.routers.images as images_router

        fake_session_type = type(
            '_BoundFakeSession',
            (_FakeSession,),
            {'calls': self._calls, 'response_error': error},
        )
        session = fake_session_type()

        async def get_fake_session() -> _FakeSession:
            return session

        monkeypatch.setattr(images_router, 'get_session', get_fake_session)

    def test_verify_url_automatic1111_uses_async_client(self, monkeypatch: MonkeyPatch) -> None:
        self._patch_client(monkeypatch)

        from open_webui.models.config import Config

        asyncio.run(Config.upsert({'image_generation.enable': True}))

        with mock_webui_user(id='1'):
            response = self.fast_api_client.post(
                self.create_url('/connections/verify'), json={'type': 'automatic1111', 'url': 'https://auto1111.example'}
            )

        assert response.status_code == 200
        assert response.json() == [{'id': 'auto-model', 'name': 'Auto Model'}]
        assert asyncio.run(Config.get('image_generation.enable')) is True
        assert self._calls == [
            {
                'url': 'https://auto1111.example/sdapi/v1/sd-models',
                'headers': {'authorization': ''},
            }
        ]

    def test_verify_url_automatic1111_reports_http_error(self, monkeypatch: MonkeyPatch) -> None:
        error = RuntimeError('upstream failure')
        self._patch_client(monkeypatch, error=error)

        from open_webui.models.config import Config

        asyncio.run(Config.upsert({'image_generation.enable': True}))

        with mock_webui_user(id='1'):
            response = self.fast_api_client.post(
                self.create_url('/connections/verify'), json={'type': 'automatic1111', 'url': 'https://auto1111.example'}
            )

        assert response.status_code == 400
        assert response.json()['detail'] == ERROR_MESSAGES.DEFAULT('502 Bad Gateway: upstream failure')
        assert asyncio.run(Config.get('image_generation.enable')) is True

    def test_verify_url_comfyui_forwards_auth_header(self, monkeypatch: MonkeyPatch) -> None:
        self._patch_client(monkeypatch)

        from open_webui.models.config import Config

        asyncio.run(Config.upsert({'image_generation.enable': True}))

        with mock_webui_user(id='1'):
            response = self.fast_api_client.post(
                self.create_url('/connections/verify'),
                json={'type': 'comfyui', 'url': 'https://comfyui.example', 'key': 'comfy-key'},
            )

        assert response.status_code == 200
        assert response.json() == [{'id': 'comfy-model', 'name': 'comfy-model'}]
        assert self._calls == [
            {
                'url': 'https://comfyui.example/object_info',
                'headers': {'Authorization': 'Bearer comfy-key'},
            }
        ]
