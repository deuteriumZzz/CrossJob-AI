"""Процесс hh не переживает приложение, которое его запустило."""

import os
import subprocess
import sys
import time

import pytest

_CHILD = """
import time
from backend.platforms.headhunter.worker import exit_with_parent
exit_with_parent(every=0.05)
print("ready", flush=True)
time.sleep(60)
"""
# родитель запускает «воркера», дожидается его и падает без уборки
_PARENT = f"""
import os, subprocess, sys
child = subprocess.Popen([sys.executable, "-c", {_CHILD!r}], stdout=subprocess.PIPE)
child.stdout.readline()
print(child.pid, flush=True)
os._exit(1)
"""


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


@pytest.mark.skipif(sys.platform == "win32", reason="getppid() не меняется")
def test_worker_exits_when_the_app_dies():
    done = subprocess.run(
        [sys.executable, "-c", _PARENT],
        capture_output=True,
        text=True,
        timeout=60,
    )
    pid = int(done.stdout)
    deadline = time.monotonic() + 10
    while _alive(pid) and time.monotonic() < deadline:
        time.sleep(0.05)
    assert not _alive(pid)
