"""Один процесс worker.py за раз (вход или поиск) и его состояние."""

from __future__ import annotations

import json
import re
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Callable, Optional

_ROOT = Path(__file__).resolve().parents[3]
_USERNAME_RE = re.compile(r"\+?\d{10,15}|[^@\s-][^@\s]*@[^@\s]+\.[^@\s]+")


def _worker_command() -> list[str]:
    if getattr(sys, "frozen", False):  # сборка PyInstaller, backend/desktop
        return [sys.executable, "--hh-worker"]
    return [sys.executable, "-m", "backend.platforms.headhunter.worker"]


def query_worker(config_dir: Path, command: str, value: str = "") -> Any:
    """Короткий запрос (города, счётчики): ждём ответ, не трогая сессию."""
    done = subprocess.run(
        [*_worker_command(), str(config_dir), command, value],
        cwd=_ROOT,
        input="",  # капчу тут спросить некого — воркер вернёт ошибку
        capture_output=True,
        encoding="utf-8",
        # С запасом: запросы ИИ в чате/анкете идут через цепочку сетей
        # и могут подождать, пока освободится бесплатная сеть.
        timeout=600,
    )
    lines = done.stdout.strip().splitlines()
    message = json.loads(lines[-1]) if lines else {}
    if "result" not in message:
        raise ValueError(message.get("error") or "hh не ответил")
    return message["result"]


class HHSession:
    """stage: idle → wait ⇄ code/captcha → done | error."""

    def __init__(
        self,
        command: Optional[list[str]] = None,
        log: str = "worker.log",
        on_event: Optional[Callable[[dict], None]] = None,
    ) -> None:
        self._command = command or _worker_command()
        self._log = log
        self._on_event = (
            on_event  # каждое событие модуля — ещё и сюда (журнал агента)
        )
        self._lock = threading.Lock()
        self._process: Optional[subprocess.Popen] = None
        self._state: dict[str, Any] = {"stage": "idle"}
        self._events: list[dict] = []
        self.scheduled = False  # заход начало расписание, а не кнопка

    def status(self, config_dir: Path, since: int = 0) -> dict[str, Any]:
        saved = config_dir / "resumes.json"
        with self._lock:  # иначе вход уже «done», а резюме ещё не видны
            resumes = (
                json.loads(saved.read_text(encoding="utf-8"))
                if saved.exists()
                else None
            )
            return {
                **self._state,
                "events": self._events[since:],
                "connected": resumes is not None,
                "resumes": resumes or [],
            }

    def login(self, config_dir: Path, username: str) -> None:
        username = username.strip()
        if not _USERNAME_RE.fullmatch(username):
            raise ValueError("Укажите телефон или email")
        self._start(config_dir, "login", username)

    def search(self, config_dir: Path, params: dict[str, Any]) -> None:
        if not (config_dir / "resumes.json").exists():
            raise ValueError("Сначала подключите hh")
        self._start(
            config_dir, "search", json.dumps(params, ensure_ascii=False)
        )

    def run(self, config_dir: Path, request: dict[str, Any]) -> None:
        """Любая команда модуля; вывод приходит событиями {"line": ...}."""
        self._start(config_dir, "run", json.dumps(request, ensure_ascii=False))

    def _start(self, config_dir: Path, command: str, value: str) -> None:
        self.cancel()
        self.scheduled = False
        config_dir.mkdir(parents=True, exist_ok=True)
        with (config_dir / self._log).open("w") as log:
            process = subprocess.Popen(
                [*self._command, str(config_dir), command, value],
                cwd=_ROOT,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                encoding="utf-8",
            )
        with self._lock:
            self._process = process
            self._state = {"stage": "wait"}
            self._events = []
        threading.Thread(
            target=self._read, args=(process, config_dir), daemon=True
        ).start()

    def answer(self, value: str) -> None:
        with self._lock:
            if self._state["stage"] not in ("code", "captcha", "input"):
                raise ValueError("Сейчас ответ не ожидается")
            assert self._process and self._process.stdin
            self._process.stdin.write(value.replace("\n", " ") + "\n")
            self._process.stdin.flush()
            self._state = {"stage": "wait"}

    def cancel(self) -> None:
        with self._lock:
            process, self._process = self._process, None
            self._state = {"stage": "idle"}
        if process and process.poll() is None:
            process.kill()
            process.wait()

    def _read(self, process: subprocess.Popen, config_dir: Path) -> None:
        assert process.stdout
        for line in process.stdout:
            message = json.loads(line)
            with self._lock:
                if process is not self._process:
                    return
                if "event" in message:
                    self._events.append(message["event"])
                    if self._on_event:
                        threading.Thread(
                            target=self._on_event,
                            args=(message["event"],),
                            daemon=True,
                        ).start()
                    self._state = {"stage": "wait"}
                elif "ask" in message:
                    self._state = {"stage": message.pop("ask"), **message}
                elif "error" in message:
                    self._state = {
                        "stage": "error",
                        "error": message["error"],
                    }
                else:
                    if "resumes" in message:
                        (config_dir / "resumes.json").write_text(
                            json.dumps(message["resumes"], ensure_ascii=False),
                            encoding="utf-8",
                        )
                    self._state = {"stage": "done"}
        process.wait()
        with self._lock:
            finished = self._state["stage"] in ("done", "error")
            if process is self._process and not finished:
                self._state = {
                    "stage": "error",
                    "error": "Модуль hh остановился, см. worker.log",
                }
