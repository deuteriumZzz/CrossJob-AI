import shlex
from pathlib import Path


class BrowserLoginRequired(RuntimeError):
    """The background browser needs an explicitly renewed session."""


def browser_login_required(
    platform: str, profile_dir: Path
) -> BrowserLoginRequired:
    command = shlex.join(
        [
            "python",
            "-m",
            "scripts.browser_login",
            platform,
            "--output-dir",
            str(profile_dir.parent),
        ]
    )
    return BrowserLoginRequired(
        f"{platform}: сессия истекла. Для ручного входа выполните {command}"
    )
