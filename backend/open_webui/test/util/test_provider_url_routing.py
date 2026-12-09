from open_webui.utils.anthropic import is_anthropic_url


def test_anthropic_model_routing_uses_the_endpoint_host() -> None:
    assert is_anthropic_url('https://api.anthropic.com/v1')
    assert not is_anthropic_url('https://models.example.com/providers/api.anthropic.com')
