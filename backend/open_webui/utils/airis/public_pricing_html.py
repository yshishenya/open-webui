"""Put current public prices into the prerendered /pricing and /features HTML.

Crawlers and clients without JavaScript never call the public billing API, so the
prerendered pages contain empty placeholders (``<div data-airis-slot="..."></div>``).
At request time we fill them from the same data the public API returns, and add a
JSON payload (``<script id="airis-public-prices">``) for the frontend to reuse.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from html import escape
from pathlib import Path
from typing import TYPE_CHECKING

from fastapi import Request
from fastapi.responses import HTMLResponse

if TYPE_CHECKING:
    from open_webui.routers.billing import (
        PublicLeadMagnetResponse,
        PublicPricingConfigResponse,
        PublicRateCardModel,
        PublicRateCardResponse,
    )

log = logging.getLogger(__name__)

PRICE_PAGES: frozenset[str] = frozenset({'pricing', 'features'})

CACHE_TTL_SECONDS = 60.0
STALE_MAX_AGE_SECONDS = 600.0
FEATURES_MODELS_LIMIT = 5

PAYLOAD_SCRIPT_ID = 'airis-public-prices'
NBSP = '\u00a0'


@dataclass(frozen=True)
class PublicPricesData:
    """The three public billing responses used to render the price pages."""

    rate_card: PublicRateCardResponse
    pricing_config: PublicPricingConfigResponse
    lead_magnet: PublicLeadMagnetResponse


@dataclass(frozen=True)
class _CacheEntry:
    data: PublicPricesData
    loaded_at: float


# ---------------------------------------------------------------------------
# Formatting
# ---------------------------------------------------------------------------


def _format_int(value: int) -> str:
    return f'{value:,}'.replace(',', NBSP)


def _format_rub_amount(value: int) -> str:
    return f'{_format_int(value)}{NBSP}₽'


def _format_kopeks(kopeks: int) -> str:
    sign = '-' if kopeks < 0 else ''
    rubles, rest = divmod(abs(kopeks), 100)
    return f'{sign}{_format_int(rubles)},{rest:02d}{NBSP}₽'


def _format_updated_date(updated_at: str) -> str | None:
    try:
        parsed = datetime.fromisoformat(updated_at.strip())
    except ValueError:
        return None
    return parsed.strftime('%d.%m.%Y')


# ---------------------------------------------------------------------------
# Slot builders (return inner HTML, empty string means "leave placeholder empty")
# ---------------------------------------------------------------------------


def _build_topups(data: PublicPricesData) -> str:
    amounts = data.pricing_config.topup_amounts_rub
    if not amounts:
        return ''
    items = ''.join(f'<span>{escape(_format_rub_amount(amount))}</span>' for amount in amounts)
    return f'<span>Суммы пополнения:</span>{items}'


def _build_free_limits(data: PublicPricesData) -> str:
    if not data.lead_magnet.enabled:
        return ''
    limits = data.pricing_config.free_limits
    lines: list[tuple[str, int, str]] = [
        ('Текст (ваши сообщения)', limits.text_in, ' токенов'),
        ('Текст (ответы)', limits.text_out, ' токенов'),
        ('Изображения', limits.images, ''),
        ('Озвучка текста', limits.tts_minutes, ' мин'),
        ('Распознавание речи', limits.stt_minutes, ' мин'),
    ]
    items = ''.join(
        f'<li>{escape(label)}: {escape(_format_int(value))}{escape(unit)}</li>'
        for label, value, unit in lines
        if value > 0
    )
    if not items:
        return ''
    cycle = f'<p>Лимиты обновляются каждые {escape(str(data.lead_magnet.cycle_days))} дней.</p>'
    return f'<ul>{items}</ul>{cycle}'


# Column title and accessor for every rate column of the table (in display order).
_RATE_COLUMNS: tuple[tuple[str, Callable[['PublicRateCardModel'], int | None]], ...] = (
    ('Ввод: 1 000 токенов', lambda model: model.rates.text_in_1000_tokens),
    ('Ответ: 1 000 токенов', lambda model: model.rates.text_out_1000_tokens),
    ('Изображение: 1024px', lambda model: model.rates.image_1024),
    ('Озвучка: 1 000 символов', lambda model: model.rates.tts_1000_chars),
    ('Распознавание: 1 минута', lambda model: model.rates.stt_minute),
)


def _build_rates(data: PublicPricesData) -> str:
    models = data.rate_card.models
    if not models:
        return ''
    columns = [(title, getter) for title, getter in _RATE_COLUMNS if any(getter(model) is not None for model in models)]
    head = ''.join(f'<th scope="col">{escape(title)}</th>' for title in ('Модель', *(title for title, _ in columns)))
    rows: list[str] = []
    for model in models:
        cells = [f'<th scope="row">{escape(model.display_name)}</th>']
        for _, getter in columns:
            value = getter(model)
            cells.append(f'<td>{escape(_format_kopeks(value)) if value is not None else "—"}</td>')
        rows.append(f'<tr>{"".join(cells)}</tr>')
    table = (
        '<table><caption>Ставки по моделям, ₽</caption>'
        f'<thead><tr>{head}</tr></thead><tbody>{"".join(rows)}</tbody></table>'
    )
    updated = _format_updated_date(data.rate_card.updated_at)
    note = f'<p>Ставки обновлены {escape(updated)}</p>' if updated else ''
    return f'{table}{note}'


def _build_models(data: PublicPricesData) -> str:
    models = data.rate_card.models[:FEATURES_MODELS_LIMIT]
    if not models:
        return ''
    items = ''.join(f'<li>{escape(model.display_name)}</li>' for model in models)
    return f'<ul>{items}</ul>'


_SLOT_BUILDERS: dict[str, dict[str, Callable[[PublicPricesData], str]]] = {
    'pricing': {
        'topups': _build_topups,
        'free-limits': _build_free_limits,
        'rates': _build_rates,
    },
    'features': {
        'models': _build_models,
    },
}


# ---------------------------------------------------------------------------
# Injection (pure)
# ---------------------------------------------------------------------------


def _json_for_script(data: PublicPricesData) -> str:
    payload = {
        'rate_card': data.rate_card.model_dump(mode='json'),
        'pricing_config': data.pricing_config.model_dump(mode='json'),
        'lead_magnet': data.lead_magnet.model_dump(mode='json'),
    }
    text = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
    return (
        text.replace('<', '\\u003c')
        .replace('>', '\\u003e')
        .replace('&', '\\u0026')
        .replace('\u2028', '\\u2028')
        .replace('\u2029', '\\u2029')
    )


def inject_public_prices(route: str, html: str, data: PublicPricesData) -> str:
    """Fill the price placeholders of ``route`` and add the JSON payload once."""
    result = html
    for slot, build in _SLOT_BUILDERS.get(route, {}).items():
        placeholder = f'<div data-airis-slot="{slot}"></div>'
        if placeholder not in result:
            continue
        inner = build(data)
        if inner:
            result = result.replace(placeholder, f'<div data-airis-slot="{slot}">{inner}</div>')

    if route in PRICE_PAGES and f'id="{PAYLOAD_SCRIPT_ID}"' not in result and '</head>' in result:
        script = f'<script id="{PAYLOAD_SCRIPT_ID}" type="application/json">{_json_for_script(data)}</script>'
        result = result.replace('</head>', f'{script}</head>', 1)
    return result


# ---------------------------------------------------------------------------
# Loading with a short cache
# ---------------------------------------------------------------------------

_cache: _CacheEntry | None = None
_lock: asyncio.Lock = asyncio.Lock()


def _now() -> float:
    return time.monotonic()


def reset_public_prices_cache() -> None:
    """Forget cached prices (used by tests)."""
    global _cache, _lock
    _cache = None
    _lock = asyncio.Lock()


async def _fetch_public_prices(request: Request) -> PublicPricesData:
    # Imported lazily: the billing router imports a large part of the app.
    from fastapi import Response
    from open_webui.routers.billing import (
        get_public_lead_magnet_config,
        get_public_pricing_config,
        get_public_rate_cards,
    )

    lead_magnet = get_public_lead_magnet_config(request)
    pricing_config = await get_public_pricing_config(request)
    rate_card = await get_public_rate_cards(request, Response())
    return PublicPricesData(rate_card=rate_card, pricing_config=pricing_config, lead_magnet=lead_magnet)


async def load_public_prices(request: Request) -> PublicPricesData | None:
    """Current public prices, cached for a minute; stale data (up to 10 min) on errors."""
    global _cache
    cached = _cache
    if cached is not None and _now() - cached.loaded_at < CACHE_TTL_SECONDS:
        return cached.data

    async with _lock:
        cached = _cache
        if cached is not None and _now() - cached.loaded_at < CACHE_TTL_SECONDS:
            return cached.data
        try:
            data = await _fetch_public_prices(request)
        except Exception:
            log.exception('Failed to load public prices for prerendered pages')
            if cached is not None and _now() - cached.loaded_at < STALE_MAX_AGE_SECONDS:
                return cached.data
            return None
        _cache = _CacheEntry(data=data, loaded_at=_now())
        return data


async def public_price_page_response(route: str, build_dir: Path, request: Request) -> HTMLResponse | None:
    """HTML of a prerendered price page with live prices, or None to use the plain static file."""
    if route not in PRICE_PAGES:
        return None
    page_path = Path(build_dir) / f'{route}.html'
    try:
        html = await asyncio.to_thread(page_path.read_text, encoding='utf-8')
    except OSError:
        return None
    data = await load_public_prices(request)
    if data is None:
        return None
    return HTMLResponse(content=inject_public_prices(route, html, data), headers={'Cache-Control': 'no-cache'})
