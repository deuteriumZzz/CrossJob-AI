import time
from pathlib import Path

from src.job_sources.linkedin.browser import init_linkedin_browser
from src.utils.browser_login import browser_login_required
from src.logging import logger
from src.utils.chrome_utils import get_with_retry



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
