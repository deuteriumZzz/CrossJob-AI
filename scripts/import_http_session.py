"""Import cookies exported from your own account without launching a browser."""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.job_sources.http_session import PLATFORM_HOSTS
from src.job_sources.session_import import import_session


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=sorted(PLATFORM_HOSTS))
    parser.add_argument("cookies", type=Path, help="JSON export from your own session")
    parser.add_argument("--output", type=Path, default=Path("data_folder/output"))
    args = parser.parse_args()
    try:
        count = import_session(args.platform, args.cookies, args.output)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Ошибка импорта: {exc}\n")
    print(f"Импортировано cookies для {args.platform} — {count}")


if __name__ == "__main__":
    main()
