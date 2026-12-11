"""Public prices written into the prerendered /pricing and /features HTML."""

import json
import re
from collections.abc import Iterator
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, Mock

import pytest
from open_webui.routers.billing import (
    PublicLeadMagnetQuotas,
    PublicLeadMagnetResponse,
    PublicPricingConfigResponse,
    PublicPricingFreeLimits,
    PublicPricingRecommendedModels,
    PublicRateCardModel,
    PublicRateCardRates,
    PublicRateCardResponse,
)
from open_webui.utils.airis import public_pricing_html as module
from open_webui.utils.airis.public_pricing_html import (
    PRICE_PAGES,
    PublicPricesData,
    inject_public_prices,
    load_public_prices,
    public_price_page_response,
    reset_public_prices_cache,
)

NBSP = '\u00a0'

PRICING_HTML = (
    '<html><head><title>t</title></head><body>'
    '<div data-airis-slot="topups"></div>'
    '<div data-airis-slot="free-limits"></div>'
    '<div data-airis-slot="rates"></div>'
    '<div data-airis-slot="models"></div>'
    '</body></html>'
)
FEATURES_HTML = PRICING_HTML


def make_model(
    name: str,
    *,
    text_in: int | None = 300,
    text_out: int | None = 15,
    image: int | None = None,
    tts: int | None = None,
    stt: int | None = None,
) -> PublicRateCardModel:
    return PublicRateCardModel(
        id=name.lower(),
        display_name=name,
        provider=None,
        capabilities=['text'],
        rates=PublicRateCardRates(
            text_in_1000_tokens=text_in,
            text_out_1000_tokens=text_out,
            image_1024=image,
            tts_1000_chars=tts,
            stt_minute=stt,
        ),
    )


def make_data(
    models: list[PublicRateCardModel] | None = None,
    *,
    topups: list[int] | None = None,
    lead_enabled: bool = True,
    free_limits: PublicPricingFreeLimits | None = None,
    updated_at: str = '2026-12-01T10:00:00Z',
    cycle_days: int = 30,
) -> PublicPricesData:
    return PublicPricesData(
        rate_card=PublicRateCardResponse(
            currency='RUB',
            updated_at=updated_at,
            models=[make_model('GPT')] if models is None else models,
        ),
        pricing_config=PublicPricingConfigResponse(
            topup_amounts_rub=[500, 1000, 15000] if topups is None else topups,
            free_limits=free_limits
            or PublicPricingFreeLimits(
                text_in=1_000_000, text_out=1_000_000, images=10, tts_minutes=60, stt_minutes=60
            ),
            popular_model_ids=[],
            recommended_model_ids=PublicPricingRecommendedModels(),
        ),
        lead_magnet=PublicLeadMagnetResponse(
            enabled=lead_enabled,
            cycle_days=cycle_days,
            quotas=PublicLeadMagnetQuotas(),
            config_version=3,
        ),
    )


def slot(html: str, name: str) -> str:
    match = re.search(rf'<div data-airis-slot="{name}">(.*?)</div>', html, re.S)
    assert match is not None, f'slot {name} not found'
    return match.group(1)


def payload(html: str) -> dict[str, dict[str, object]]:
    match = re.search(r'<script id="airis-public-prices" type="application/json">(.*?)</script>', html, re.S)
    assert match is not None
    raw = match.group(1)
    return json.loads(raw)


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    reset_public_prices_cache()
    yield
    reset_public_prices_cache()


def test_price_pages() -> None:
    assert PRICE_PAGES == frozenset({'pricing', 'features'})


# --- formatting -------------------------------------------------------------


def test_money_is_formatted_from_kopeks() -> None:
    models = [
        make_model('A', text_in=300, text_out=15),
        make_model('B', text_in=150000, text_out=None),
    ]
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data(models)), 'rates')
    assert f'<td>3,00{NBSP}₽</td>' in html
    assert f'<td>0,15{NBSP}₽</td>' in html
    assert f'<td>1{NBSP}500,00{NBSP}₽</td>' in html
    assert '<td>—</td>' in html


def test_topups_use_nonbreaking_thousands() -> None:
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data()), 'topups')
    assert html == (
        '<span>Суммы пополнения:</span>'
        f'<span>500{NBSP}₽</span><span>1{NBSP}000{NBSP}₽</span><span>15{NBSP}000{NBSP}₽</span>'
    )


def test_free_limits_items_and_cycle() -> None:
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data(cycle_days=14)), 'free-limits')
    assert html.startswith('<ul>') and '</ul>' in html
    assert f'<li>Текст (ваши сообщения): 1{NBSP}000{NBSP}000 токенов</li>' in html
    assert f'<li>Текст (ответы): 1{NBSP}000{NBSP}000 токенов</li>' in html
    assert '<li>Изображения: 10</li>' in html
    assert '<li>Озвучка текста: 60 мин</li>' in html
    assert '<li>Распознавание речи: 60 мин</li>' in html
    assert html.endswith('<p>Лимиты обновляются каждые 14 дней.</p>')


def test_free_limits_skip_zero_items() -> None:
    limits = PublicPricingFreeLimits(text_in=0, text_out=0, images=5, tts_minutes=0, stt_minutes=0)
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data(free_limits=limits)), 'free-limits')
    assert html.count('<li>') == 1
    assert '<li>Изображения: 5</li>' in html


def test_free_limits_empty_when_disabled_or_all_zero() -> None:
    disabled = inject_public_prices('pricing', PRICING_HTML, make_data(lead_enabled=False))
    assert '<div data-airis-slot="free-limits"></div>' in disabled
    zero = PublicPricingFreeLimits(text_in=0, text_out=0, images=0, tts_minutes=0, stt_minutes=0)
    all_zero = inject_public_prices('pricing', PRICING_HTML, make_data(free_limits=zero))
    assert '<div data-airis-slot="free-limits"></div>' in all_zero


def test_rates_table_structure_and_date() -> None:
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data()), 'rates')
    assert '<caption>Ставки по моделям, ₽</caption>' in html
    assert '<th scope="col">Модель</th>' in html
    assert '<th scope="col">Ввод: 1 000 токенов</th>' in html
    assert '<th scope="col">Ответ: 1 000 токенов</th>' in html
    assert '<th scope="row">GPT</th>' in html
    assert '<p>Ставки обновлены 01.12.2026</p>' in html


def test_rates_omit_date_when_unparseable() -> None:
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data(updated_at='вчера')), 'rates')
    assert '<table>' in html
    assert 'Ставки обновлены' not in html


def test_rates_omit_columns_without_values() -> None:
    models = [make_model('A', text_in=300, text_out=None, image=None, tts=None, stt=6000)]
    html = slot(inject_public_prices('pricing', PRICING_HTML, make_data(models)), 'rates')
    assert 'Ввод: 1 000 токенов' in html
    assert 'Распознавание: 1 минута' in html
    assert 'Ответ: 1 000 токенов' not in html
    assert 'Изображение: 1024px' not in html
    assert 'Озвучка: 1 000 символов' not in html
    assert f'60,00{NBSP}₽' in html


def test_models_slot_lists_first_five() -> None:
    models = [make_model(f'Model{i}') for i in range(8)]
    html = slot(inject_public_prices('features', FEATURES_HTML, make_data(models)), 'models')
    assert html == '<ul>' + ''.join(f'<li>Model{i}</li>' for i in range(5)) + '</ul>'


# --- escaping ---------------------------------------------------------------


def test_dynamic_text_is_escaped() -> None:
    evil = '<script>x</script> & "q"'
    data = make_data([make_model(evil)])
    pricing = inject_public_prices('pricing', PRICING_HTML, data)
    features = inject_public_prices('features', FEATURES_HTML, data)
    escaped = '&lt;script&gt;x&lt;/script&gt; &amp; &quot;q&quot;'
    assert f'<th scope="row">{escaped}</th>' in slot(pricing, 'rates')
    assert f'<li>{escaped}</li>' in slot(features, 'models')
    assert '<script>x</script>' not in pricing
    assert '<script>x</script>' not in features


# --- which slots on which page ----------------------------------------------


def test_pricing_page_fills_only_its_slots() -> None:
    html = inject_public_prices('pricing', PRICING_HTML, make_data())
    assert slot(html, 'topups') and slot(html, 'free-limits') and slot(html, 'rates')
    assert '<div data-airis-slot="models"></div>' in html


def test_features_page_fills_only_models() -> None:
    html = inject_public_prices('features', FEATURES_HTML, make_data())
    assert slot(html, 'models')
    for name in ('topups', 'free-limits', 'rates'):
        assert f'<div data-airis-slot="{name}"></div>' in html


def test_missing_placeholder_is_skipped() -> None:
    page = '<html><head></head><body><div data-airis-slot="rates"></div></body></html>'
    html = inject_public_prices('pricing', page, make_data())
    assert 'data-airis-slot="topups"' not in html
    assert 'data-airis-slot="free-limits"' not in html
    assert slot(html, 'rates')


def test_empty_data_leaves_placeholders_empty() -> None:
    zero = PublicPricingFreeLimits(text_in=0, text_out=0, images=0, tts_minutes=0, stt_minutes=0)
    data = make_data([], topups=[], free_limits=zero)
    pricing = inject_public_prices('pricing', PRICING_HTML, data)
    features = inject_public_prices('features', FEATURES_HTML, data)
    for name in ('topups', 'free-limits', 'rates'):
        assert f'<div data-airis-slot="{name}"></div>' in pricing
    assert '<div data-airis-slot="models"></div>' in features


def test_unknown_route_is_untouched() -> None:
    assert inject_public_prices('about', PRICING_HTML, make_data()) == PRICING_HTML


# --- JSON payload -----------------------------------------------------------


def test_payload_inserted_once_before_head_end() -> None:
    html = inject_public_prices('pricing', PRICING_HTML, make_data())
    assert html.count('id="airis-public-prices"') == 1
    assert '</script></head>' in html
    data = payload(html)
    assert set(data) == {'rate_card', 'pricing_config', 'lead_magnet'}
    assert data['rate_card']['currency'] == 'RUB'
    assert data['pricing_config']['topup_amounts_rub'] == [500, 1000, 15000]
    assert data['lead_magnet']['cycle_days'] == 30


def test_payload_is_safe_inside_script() -> None:
    nasty = '</script><b>&amp; \u2028 \u2029'
    html = inject_public_prices('pricing', PRICING_HTML, make_data([make_model(nasty)]))
    match = re.search(r'<script id="airis-public-prices" type="application/json">(.*?)</script>', html, re.S)
    assert match is not None
    raw = match.group(1)
    for forbidden in ('<', '>', '&', '\u2028', '\u2029'):
        assert forbidden not in raw
    assert json.loads(raw)['rate_card']['models'][0]['display_name'] == nasty


def test_injection_is_idempotent() -> None:
    data = make_data()
    once = inject_public_prices('pricing', PRICING_HTML, data)
    twice = inject_public_prices('pricing', once, data)
    assert twice == once
    assert twice.count('id="airis-public-prices"') == 1


def test_payload_not_duplicated_if_page_already_has_it() -> None:
    page = '<html><head><script id="airis-public-prices" type="application/json">{}</script></head></html>'
    assert inject_public_prices('features', page, make_data()) == page


# --- cache ------------------------------------------------------------------


@pytest.fixture
def loaders(monkeypatch: pytest.MonkeyPatch) -> dict[str, Mock]:
    data = make_data()
    mocks = {
        'lead': Mock(return_value=data.lead_magnet),
        'pricing': AsyncMock(return_value=data.pricing_config),
        'rates': AsyncMock(return_value=data.rate_card),
    }
    monkeypatch.setattr('open_webui.routers.billing.get_public_lead_magnet_config', mocks['lead'])
    monkeypatch.setattr('open_webui.routers.billing.get_public_pricing_config', mocks['pricing'])
    monkeypatch.setattr('open_webui.routers.billing.get_public_rate_cards', mocks['rates'])
    return mocks


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    now = [1000.0]
    monkeypatch.setattr(module, '_now', lambda: now[0])
    return now


@pytest.mark.asyncio
async def test_cache_hit_within_ttl(loaders: dict[str, Mock], clock: list[float]) -> None:
    request = MagicMock()
    first = await load_public_prices(request)
    clock[0] += 30
    second = await load_public_prices(request)
    assert first is not None and second is first
    assert loaders['lead'].call_count == 1
    assert loaders['pricing'].await_count == 1
    assert loaders['rates'].await_count == 1


@pytest.mark.asyncio
async def test_cache_reload_after_ttl_and_reset(loaders: dict[str, Mock], clock: list[float]) -> None:
    request = MagicMock()
    await load_public_prices(request)
    clock[0] += 61
    await load_public_prices(request)
    assert loaders['rates'].await_count == 2
    reset_public_prices_cache()
    await load_public_prices(request)
    assert loaders['rates'].await_count == 3


@pytest.mark.asyncio
async def test_loader_receives_request_and_response(loaders: dict[str, Mock], clock: list[float]) -> None:
    request = MagicMock()
    await load_public_prices(request)
    loaders['lead'].assert_called_once_with(request)
    loaders['pricing'].assert_awaited_once_with(request)
    assert loaders['rates'].await_args.args[0] is request
    assert len(loaders['rates'].await_args.args) == 2


@pytest.mark.asyncio
async def test_error_returns_stale_then_none(loaders: dict[str, Mock], clock: list[float]) -> None:
    request = MagicMock()
    first = await load_public_prices(request)
    loaders['rates'].side_effect = RuntimeError('db down')

    clock[0] += 120
    assert await load_public_prices(request) is first  # stale but younger than 10 minutes

    clock[0] += 600
    assert await load_public_prices(request) is None  # too old

    reset_public_prices_cache()
    assert await load_public_prices(request) is None  # nothing cached


@pytest.mark.asyncio
async def test_concurrent_requests_load_once(loaders: dict[str, Mock], clock: list[float]) -> None:
    import asyncio

    request = MagicMock()
    results = await asyncio.gather(*(load_public_prices(request) for _ in range(5)))
    assert all(item is results[0] for item in results)
    assert loaders['rates'].await_count == 1


# --- page response ----------------------------------------------------------


@pytest.mark.asyncio
async def test_page_response_has_prices(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / 'pricing.html').write_text(PRICING_HTML, encoding='utf-8')
    monkeypatch.setattr(module, 'load_public_prices', AsyncMock(return_value=make_data()))
    response = await public_price_page_response('pricing', tmp_path, MagicMock())
    assert response is not None
    body = response.body.decode('utf-8')
    assert slot(body, 'rates')
    assert 'id="airis-public-prices"' in body
    assert response.headers['cache-control'] == 'no-cache'
    assert response.media_type == 'text/html'


@pytest.mark.asyncio
async def test_page_response_none_when_file_missing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    loader = AsyncMock(return_value=make_data())
    monkeypatch.setattr(module, 'load_public_prices', loader)
    assert await public_price_page_response('pricing', tmp_path, MagicMock()) is None


@pytest.mark.asyncio
async def test_page_response_none_when_data_unavailable(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / 'features.html').write_text(FEATURES_HTML, encoding='utf-8')
    monkeypatch.setattr(module, 'load_public_prices', AsyncMock(return_value=None))
    assert await public_price_page_response('features', tmp_path, MagicMock()) is None


@pytest.mark.asyncio
async def test_page_response_ignores_other_routes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / 'secret.html').write_text('x', encoding='utf-8')
    monkeypatch.setattr(module, 'load_public_prices', AsyncMock(return_value=make_data()))
    assert await public_price_page_response('secret', tmp_path, MagicMock()) is None
