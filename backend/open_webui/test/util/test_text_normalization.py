"""Compatibility of machine versions, email addresses and tool-policy text."""

import pytest


@pytest.mark.parametrize('version', [None, ' latest ', '0.17.21', '0.018.0', '1.0.0'])
def test_requested_version(version: str | None) -> None:
    from open_webui.utils.machines.managed import requested_version

    assert requested_version(version) == (version.strip() if version else 'latest')


@pytest.mark.parametrize('version', ['0.17.20', '0.16.22', '1.2', '1.2.3.4', '1..3', 'v1.2.3'])
def test_requested_version_rejects_old_or_incomplete_version(version: str) -> None:
    from open_webui.utils.machines.managed import MachineError, requested_version

    with pytest.raises(MachineError):
        requested_version(version)


@pytest.mark.parametrize(
    ('address', 'valid'),
    [
        ('name@localhost', True),
        ('name@sub.example.org', True),
        ('@domain.org', False),
        ('name@host', False),
        ('name@.org', False),
        ('name@host.', False),
    ],
)
def test_email_format(address: str, valid: bool) -> None:
    from open_webui.utils.misc import validate_email_format

    assert validate_email_format(address) is valid


def test_strip_only_complete_approval_blocks() -> None:
    from open_webui.utils.tool_calling import strip_tool_approval_prompt

    block = '<tool_approval_policy>\nAsk first.\n</tool_approval_policy>'
    unfinished = '<tool_approval_policy>\nDraft'
    assert strip_tool_approval_prompt('System\n' + block + '\nKeep\n' + block + '\n' + unfinished) == (
        'System\nKeep\n' + unfinished
    )
    assert strip_tool_approval_prompt(block + block) == ''
    assert strip_tool_approval_prompt('Plain prompt') == 'Plain prompt'
    assert strip_tool_approval_prompt(None) is None
