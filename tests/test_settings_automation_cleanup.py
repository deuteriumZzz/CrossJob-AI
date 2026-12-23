"""Settings automation defaults must not ship seeded demo health or quota usage."""

from src.webui import api, settings_automation as sa


def test_default_automation_state_has_no_demo_data():
    state = sa.default_automation_state()

    assert state.platform_health == {}
    assert state.logs == []
    assert (
        state.status_quotas.invitation.used,
        state.status_quotas.interview.used,
        state.status_quotas.offer.used,
        state.status_quotas.rejection.used,
    ) == (0, 0, 0, 0)


def test_sanitize_drops_legacy_seeded_health_and_usage():
    state = sa.default_automation_state()
    state.platform_health = {
        "headhunter": sa.PlatformHealth(
            state="paused", reason="выросла капча — нужна ручная проверка"
        ),
        "avito": sa.PlatformHealth(state="ok"),
    }
    state.status_quotas.invitation.used = 2
    state.status_quotas.interview.used = 1
    state.status_quotas.rejection.used = 4

    cleaned = api._sanitize_automation_state(state)

    assert cleaned.platform_health == {}
    assert (
        cleaned.status_quotas.invitation.used,
        cleaned.status_quotas.interview.used,
        cleaned.status_quotas.offer.used,
        cleaned.status_quotas.rejection.used,
    ) == (0, 0, 0, 0)


def test_sanitize_keeps_real_health_and_real_usage():
    state = sa.default_automation_state()
    state.platform_health = {
        "linkedin": sa.PlatformHealth(state="error", reason="сессия истекла"),
    }
    state.status_quotas.invitation.used = 4

    cleaned = api._sanitize_automation_state(state)

    assert "linkedin" in cleaned.platform_health
    assert cleaned.status_quotas.invitation.used == 4
