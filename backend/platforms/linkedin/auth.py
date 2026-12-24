import time
from pathlib import Path

from backend.browser.chrome import get_with_retry
from backend.browser.login import browser_login_required
from backend.platforms.linkedin.browser import init_linkedin_browser


class LinkedInSession:
    """Persistent LinkedIn profile used by the background browser."""

    def __init__(self, profile_dir: Path):
        self.profile_dir = profile_dir
        self.driver = init_linkedin_browser(profile_dir)

    def ensure_logged_in(self, parameters: dict) -> None:
        get_with_retry(self.driver, "https://www.linkedin.com/feed/")
        time.sleep(3)
        if "/feed" in self.driver.current_url:
            return
        raise browser_login_required("linkedin", self.profile_dir)

    def quit(self) -> None:
        self.driver.quit()
