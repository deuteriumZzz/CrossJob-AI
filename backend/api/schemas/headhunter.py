"""Поля поиска и расписания hh.ru."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from backend.platforms.headhunter import schedule as hh_schedule


class HHSearchRequest(BaseModel):
    resume_id: str = ""
    queries: list[str] = []
    salary: Optional[int] = None
    only_with_salary: bool = False
    fmt: list[str] = []
    emp: str = ""
    stop: list[str] = []
    city: list[str] = []
    city_any: bool = False
    reloc: list[str] = []
    excl: list[str] = []
    accr: bool = False
    mode: str = "normal"
    rules: list[str] = []
    rule_text: str = ""
    letter_always: bool = False
    letter_mode: Literal["ai", "own"] = "ai"
    letter_style: Literal["memorable", "neutral", "classic"] = "neutral"
    letter_tone: str = "natural"
    letter_contacts: str = Field("", max_length=300)
    letter_prompt: str = Field("", max_length=8000)
    letter_own: str = Field("", max_length=5000)
    letter_notes: str = Field("", max_length=2000)
    letter_links: str = Field("", max_length=3000)
    industry: str = Field("", max_length=500)
    metro: str = Field("", max_length=500)
    email_employer: bool = False
    send: bool = False
    limit: int = Field(10, ge=1, le=200)
    experience: str = Field("", pattern=r"^[a-zA-Z0-9]*$")
    period: int = Field(0, ge=0, le=30)
    # флаги apply-vacancies модуля: --search-field name, --skip-tests,
    # --label (справочник hh vacancy_label), --order-by
    title_only: bool = False
    skip_tests: bool = False
    labels: list[
        Literal[
            "not_from_agency",
            "low_performance",
            "with_address",
            "accept_labor_contract",
            "internship",
            "accredited_it",
            "night_shifts",
            "with_salary",
            "accept_kids",
            "accept_teens",
        ]
    ] = []
    order_by: Literal[
        "",
        "relevance",
        "publication_time",
        "salary_desc",
        "salary_asc",
        "distance",
    ] = ""
    schedule: Literal[
        "", "fullDay", "shift", "flexible", "remote", "flyInFlyOut"
    ] = ""
    employment_values: list[
        Literal["full", "part", "project", "probation", "volunteer"]
    ] = Field(default_factory=list, max_length=5)
    work_schedule_by_days: list[
        Literal[
            "FIVE_ON_TWO_OFF",
            "TWO_ON_TWO_OFF",
            "SIX_ON_ONE_OFF",
            "THREE_ON_THREE_OFF",
            "FOUR_ON_FOUR_OFF",
            "FOUR_ON_THREE_OFF",
            "FOUR_ON_TWO_OFF",
            "THREE_ON_TWO_OFF",
            "TWO_ON_ONE_OFF",
            "ONE_ON_THREE_OFF",
            "ONE_ON_TWO_OFF",
            "WEEKEND",
            "FLEXIBLE",
            "OTHER",
        ]
    ] = Field(default_factory=list, max_length=14)
    search_fields: list[Literal["name", "company_name", "description"]] = (
        Field(default_factory=list, max_length=3)
    )
    currency: Literal["", "RUR", "USD", "EUR"] = ""
    professional_role_ids: list[
        Annotated[str, Field(pattern=r"^[0-9]{1,15}$")]
    ] = Field(default_factory=list, max_length=100)
    employer_ids: list[Annotated[str, Field(pattern=r"^[0-9]{1,15}$")]] = (
        Field(default_factory=list, max_length=100)
    )
    excluded_employer_ids: list[
        Annotated[str, Field(pattern=r"^[0-9]{1,15}$")]
    ] = Field(default_factory=list, max_length=100)
    date_from: str = Field("", pattern=r"^$|^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    date_to: str = Field("", pattern=r"^$|^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    no_magic: bool = False
    top_lat: float | None = Field(None, ge=-90, le=90, allow_inf_nan=False)
    bottom_lat: float | None = Field(None, ge=-90, le=90, allow_inf_nan=False)
    left_lng: float | None = Field(None, ge=-180, le=180, allow_inf_nan=False)
    right_lng: float | None = Field(None, ge=-180, le=180, allow_inf_nan=False)
    sort_point_lat: float | None = Field(
        None, ge=-90, le=90, allow_inf_nan=False
    )
    sort_point_lng: float | None = Field(
        None, ge=-180, le=180, allow_inf_nan=False
    )

    @model_validator(mode="after")
    def validate_native_filters(self) -> "HHSearchRequest":
        self.letter_contacts = hh_schedule.real_contacts(self.letter_contacts)
        for value in (self.date_from, self.date_to):
            if value:
                datetime.fromisoformat(value)
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Начало периода должно быть раньше окончания")
        bounds = (self.top_lat, self.bottom_lat, self.left_lng, self.right_lng)
        if any(v is not None for v in bounds) and not all(
            v is not None for v in bounds
        ):
            raise ValueError("Укажите все четыре границы области")
        if (
            self.top_lat is not None
            and self.bottom_lat is not None
            and self.top_lat < self.bottom_lat
        ):
            raise ValueError("Верхняя граница должна быть севернее нижней")
        if (self.sort_point_lat is None) != (self.sort_point_lng is None):
            raise ValueError("Укажите обе координаты точки сортировки")
        return self


class HHSchedule(BaseModel):
    notify: bool = False
    apply: bool = False
    bump: bool = False
    reply: bool = False
    remind: bool = False
    per_day: int = Field(30, ge=1, le=200)
    days: list[int] = Field([0, 1, 2, 3, 4, 5, 6], max_length=7)
    hours: list[int] = Field(
        list(hh_schedule.SLOTS), min_length=1, max_length=24
    )
    params: HHSearchRequest = HHSearchRequest()
    chat_farewell: str = Field("", max_length=300)
    chat_bump: str = Field("", max_length=1000)

    @field_validator("days", "hours")
    @classmethod
    def _in_range(cls, v: list[int], info) -> list[int]:
        top = 7 if info.field_name == "days" else 24
        if any(not 0 <= x < top for x in v):
            raise ValueError("вне диапазона")
        return sorted(set(v))
