"""Explicit, interactive renewal of a platform's persistent browser session."""

import argparse
from pathlib import Path

from backend.platforms.avito.browser import init_avito_browser
from backend.platforms.linkedin.browser import init_linkedin_browser


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Войти вручную в профиль площадки"
    )
    parser.add_argument("platform", choices=("linkedin", "avito"))
    parser.add_argument(
        "--output-dir",
        required=True,
        type=Path,
        help="Папка output приложения",
    )
    args = parser.parse_args()
    if args.platform == "linkedin":
        launch = init_linkedin_browser
        profile = args.output_dir / ".linkedin_profile"
        url = "https://www.linkedin.com/login"
    else:
        launch = init_avito_browser
        profile = args.output_dir / ".chrome_profile_avito"
        url = "https://www.avito.ru/"
    driver = launch(profile, headless=False)
    try:
        driver.get(url)
        input(
            "Войдите в аккаунт в открытом окне и нажмите Enter здесь после входа. "
        )
    finally:
        driver.quit()


if __name__ == "__main__":
    main()
