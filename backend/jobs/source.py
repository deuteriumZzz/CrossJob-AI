from typing import Protocol

from backend.jobs.job import Job


class JobSource(Protocol):
    def search(self, preferences: dict) -> list[Job]: ...
