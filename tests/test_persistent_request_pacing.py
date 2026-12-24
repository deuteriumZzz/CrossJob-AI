"""HTTP request pacing survives independent worker processes."""

import subprocess
import sys

import pytest

from backend.platforms.common import request_pacing as pacing
from backend.platforms.common.block_detection import PlatformBlockedError


def _worker(output, platform, action):
    script = (
        "import sys, time\n"
        "from backend.platforms.common import request_pacing as pacing\n"
        "from pathlib import Path\n"
        "platform, output, action = sys.argv[1:]\n"
        "with pacing.request_policy(platform, {'outputFileDirectory': Path(output)}):\n"
        "    if action == 'block': pacing.note_rate_limit(platform, '120')\n"
        "    elif action == 'wait': pacing.wait_before_request(platform); print(time.time(), flush=True)\n"
    )
    return subprocess.run(
        [sys.executable, "-c", script, platform, str(output), action],
        capture_output=True,
        text=True,
        timeout=15,
    )


def test_rate_limit_survives_new_process(tmp_path):
    assert _worker(tmp_path, "getmatch", "block").returncode == 0
    result = _worker(tmp_path, "getmatch", "wait")
    assert result.returncode != 0
    assert "PlatformBlockedError" in result.stderr


def test_rate_limit_is_isolated_by_platform(tmp_path):
    assert _worker(tmp_path, "geekjob", "block").returncode == 0
    assert _worker(tmp_path, "habr_career", "wait").returncode == 0


def test_parallel_processes_reserve_different_request_slots(tmp_path):
    script = (
        "import sys, time\n"
        "from pathlib import Path\n"
        "from backend.platforms.common.request_pacing import request_policy, wait_before_request\n"
        "with request_policy('geekjob', {'outputFileDirectory': Path(sys.argv[1])}):\n"
        "    wait_before_request('geekjob')\n"
        "    print(time.time(), flush=True)\n"
    )
    workers = [
        subprocess.Popen(
            [sys.executable, "-c", script, str(tmp_path)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        for _ in range(2)
    ]
    results = [worker.communicate(timeout=15) for worker in workers]
    assert all(worker.returncode == 0 for worker in workers), results
    timestamps = sorted(float(output.strip()) for output, _ in results)
    assert timestamps[1] - timestamps[0] >= 2.5


def test_hh_policy_does_not_create_persistent_limit(tmp_path):
    assert _worker(tmp_path, "headhunter", "block").returncode == 0
    assert _worker(tmp_path, "headhunter", "wait").returncode == 0
    assert not list(tmp_path.iterdir())


def test_adaptive_delay_grows_on_error_and_recovers(monkeypatch, tmp_path):
    clock = [1000.0]
    sleeps = []
    monkeypatch.setattr(pacing.time, "time", lambda: clock[0])
    monkeypatch.setattr(pacing.time, "monotonic", lambda: clock[0])

    def sleep(delay):
        sleeps.append(delay)
        clock[0] += delay

    monkeypatch.setattr(pacing.time, "sleep", sleep)
    pacing._reset_for_tests()
    try:
        preferences = {"outputFileDirectory": tmp_path}
        with pacing.request_policy("getmatch", preferences):
            pacing.wait_before_request("getmatch")
            pacing.note_request_result("getmatch", 503)
            pacing.wait_before_request("getmatch")
            increased = sum(sleeps)
            assert increased > 3
            pacing.note_request_result("getmatch", 200)
            pacing.wait_before_request("getmatch")
            assert sum(sleeps) - increased < increased
    finally:
        pacing._reset_for_tests()


def test_transport_error_adapts_without_affecting_other_platform(
    monkeypatch, tmp_path
):
    clock = [1000.0]
    monkeypatch.setattr(pacing.time, "time", lambda: clock[0])
    monkeypatch.setattr(pacing.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(
        pacing.time,
        "sleep",
        lambda seconds: clock.__setitem__(0, clock[0] + seconds),
    )
    pacing._reset_for_tests()
    try:
        preferences = {"outputFileDirectory": tmp_path}
        with pacing.request_policy("geekjob", preferences):
            pacing.wait_before_request("geekjob")
            pacing.note_request_error("geekjob")
            before = clock[0]
            pacing.wait_before_request("geekjob")
            assert clock[0] - before > 3
        with pacing.request_policy("getmatch", preferences):
            before = clock[0]
            pacing.wait_before_request("getmatch")
            assert clock[0] == before
    finally:
        pacing._reset_for_tests()


def test_existing_cooldown_is_honored_in_current_process(tmp_path):
    with pacing.request_policy("linkedin", {"outputFileDirectory": tmp_path}):
        pacing.note_rate_limit("linkedin", "60")
    pacing._reset_for_tests()
    with pacing.request_policy("linkedin", {"outputFileDirectory": tmp_path}):
        with pytest.raises(PlatformBlockedError):
            pacing.wait_before_request("linkedin")
