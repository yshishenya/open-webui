"""Rendering checks for the return_v1/return_news template in both formats."""

from html import unescape

import pytest
from open_webui.utils import email

CHAT_URL = 'https://chat.airis.you/?utm_source=airis&utm_medium=email&utm_campaign=return-test&utm_content=return_tried'
HOSTILE = '<script>alert(1)</script>'

KEY_SENTENCES = {
    'new': 'Вы зарегистрировались в AIRIS, но, похоже, так и не получили первый ответ.',
    'tried': 'Вы уже пользовались AIRIS. С тех пор мы многое доработали.',
    'balance': 'Напоминаем: на вашем балансе в AIRIS осталось 412 ₽.',
}
SUBJECTS = {
    'new': 'С чего начать в AIRIS: три готовые задачи',
    'tried': 'Что изменилось в AIRIS',
    'balance': 'На вашем балансе в AIRIS 412 ₽',
}


def render(segment: str, greeting: str = 'Здравствуйте, Анна!', balance_until: str = '') -> tuple[str, str]:
    service = email.EmailService()
    service.reply_to = 'support@airis.you'
    is_balance = segment == 'balance'
    return service.render_template(
        'return_v1/return_news',
        greeting=greeting,
        segment=segment,
        subject=SUBJECTS.get(segment, SUBJECTS['tried']),
        balance='412' if is_balance else '',
        balance_until=balance_until if is_balance else '',
        chat_url=CHAT_URL,
    )


def normalized(rendered: str) -> str:
    return ' '.join(unescape(rendered).split())


@pytest.mark.parametrize('segment', ['new', 'tried', 'balance'])
def test_segment_key_sentence_and_single_action_link(segment: str) -> None:
    html, text = render(segment)
    for rendered in (html, text):
        assert KEY_SENTENCES[segment] in normalized(rendered)
        assert 'Ян, команда AIRIS' in rendered
    assert html.count('https://chat.airis.you/') == 1 and html.count('href="') == 1
    assert text.count('https://chat.airis.you/') == 1
    assert f'Открыть AIRIS: {CHAT_URL}\n' in text
    assert '>Открыть AIRIS</a' in html and html.count('Открыть AIRIS') == 1
    assert f'<title>{SUBJECTS[segment]}</title>' in html
    assert ('<ul>' in html) == (segment != 'tried')
    assert '<img' not in html and 'Нужна помощь' not in html + text


@pytest.mark.parametrize('segment', ['new', 'tried', 'balance'])
def test_hostile_greeting_is_escaped_in_html_only(segment: str) -> None:
    html, text = render(segment, greeting=HOSTILE)
    assert '<script>' not in html and '&lt;script&gt;' in html
    assert HOSTILE in text


@pytest.mark.parametrize('segment', ['new', 'tried', 'balance'])
def test_balance_values_only_in_balance_segment(segment: str) -> None:
    html, text = render(segment, balance_until='17 апреля 2027 года')
    for rendered in (html, text):
        content = normalized(rendered)
        assert ('412 ₽' in content) == (segment == 'balance')
        assert ('17 апреля 2027 года' in content) == (segment == 'balance')
    if segment == 'balance':
        assert 'Средства действуют до 17 апреля 2027 года.' in normalized(text)


def test_balance_without_expiry_has_no_validity_sentence() -> None:
    html, text = render('balance')
    for rendered in (html, text):
        assert 'Средства действуют' not in rendered and '412 ₽' in rendered
    assert 'осталось 412 ₽.\n\nИх можно потратить' in text


def test_unknown_segment_falls_back_to_tried() -> None:
    html, text = render('unexpected')
    for rendered in (html, text):
        assert KEY_SENTENCES['tried'] in normalized(rendered)
        assert '412' not in rendered


@pytest.mark.parametrize('segment', ['new', 'tried', 'balance', 'unexpected'])
def test_no_template_leftovers(segment: str) -> None:
    html, text = render(segment, balance_until='17 апреля 2027 года')
    for rendered in (html, text):
        assert '{{' not in rendered and '{%' not in rendered and '}}' not in rendered and '%}' not in rendered
