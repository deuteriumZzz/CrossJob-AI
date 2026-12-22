"""Pydantic-схемы и pure-логика слоя автоматизации/отладки/надёжности.

Модуль используется FastAPI-эндпоинтами /api/settings/diff, /dry-run,
/health-check, /versions, /profiles/fork и /automation. Клиентский слой
(ui-next/settings-automation.js) повторяет те же правила валидации и
детерминированный расчёт diff/Dry-Run для демо-режима.

Правила разделены на:
- Hard-фильтры (жёсткий отсев): ключевые слова/должности, стоп-слова,
  компании-исключения, правила skip, дубликаты;
- Soft-фильтры (влияют на Match Score): уровень, занятость, формат,
  зарплата, свежесть — снижают итоговый балл, а не отсеивают сразу.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Literal, Optional, Union
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator

PLATFORMS: dict[str, dict[str, str]] = {
    "headhunter": {"label": "hh.ru", "short": "hh.ru"},
    "telegram": {"label": "Telegram", "short": "Telegram"},
    "habr_career": {"label": "Хабр Карьера", "short": "Хабр"},
    "linkedin": {"label": "LinkedIn", "short": "LinkedIn"},
    "avito": {"label": "Авито", "short": "Авито"},
    "geekjob": {"label": "GeekJob", "short": "GeekJob"},
    "getmatch": {"label": "GetMatch", "short": "GetMatch"},
}
DEFAULT_PRIORITY = list(PLATFORMS)
PROVIDERS = [
    {"id": "gemini", "label": "Gemini"},
    {"id": "claude", "label": "Anthropic"},
    {"id": "deepseek", "label": "DeepSeek"},
    {"id": "groq", "label": "Groq"},
    {"id": "openai", "label": "OpenAI"},
]
PROXY_URL_RE = re.compile(r"^(https?|socks5?|socks4)://[^/\s:]+(?::\d{1,5})?(?:/.*)?$", re.IGNORECASE)
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

HARD_FILTER_KEYS = [
    "keywords_positions",
    "title_stop_words",
    "company_blacklist",
    "rules_skip",
    "cross_source_duplicates",
]
SOFT_FILTER_KEYS = ["level", "employment", "format", "salary", "freshness"]
STATUS_KEYS = ("invitation", "interview", "offer", "rejection")
STATUS_LABELS = {
    "invitation": "Приглашения",
    "interview": "Интервью",
    "offer": "Офферы",
    "rejection": "Отказы",
}


# ── Автоматизация: правила «Если → То» ─────────────────────────────────
class RuleCondition(BaseModel):
    """Условие правила.

    company_in_blacklist — компания в search.company_blacklist.
    match_score > N       — финальный Match Score выше N (0..10).
    salary > median       — зарплата выше медианы последних вакансий.
    """

    type: Literal["company_in_blacklist", "match_score", "salary"]
    operator: Optional[Literal[">", ">="]] = None
    value: Optional[Union[float, Literal["median"]]] = None

    @model_validator(mode="after")
    def _validate_condition(self) -> "RuleCondition":
        if self.type == "match_score":
            if not isinstance(self.value, (int, float)) or not 0 <= float(self.value) <= 10:
                raise ValueError("match_score требует числовой порог value от 0 до 10")
            if self.operator is None:
                self.operator = ">"
        elif self.type == "salary":
            if self.value != "median":
                self.value = "median"
            if self.operator is None:
                self.operator = ">"
        elif self.type == "company_in_blacklist":
            self.value = None
        return self


class AutomationRule(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    name: Optional[str] = Field(None, max_length=120)
    enabled: bool = True
    condition: RuleCondition
    action: Literal["skip", "priority_telegram_alert", "require_manual_review"]
    order: Optional[int] = Field(None, ge=0)


class AutomationConfig(BaseModel):
    retry_interval_min: int = Field(15, ge=1, le=3600)
    retry_interval_max: int = Field(120, ge=1, le=3600)
    proxy_url: str = Field("", max_length=2048)
    proxy_enabled: bool = False

    @field_validator("proxy_url")
    @classmethod
    def _validate_proxy(cls, value: str) -> str:
        value = value.strip()
        if value and not PROXY_URL_RE.match(value):
            raise ValueError("Некорректный URL прокси — ожидается http://, https:// или socks5://host:port")
        return value

    @model_validator(mode="after")
    def _validate_interval(self) -> "AutomationConfig":
        if self.retry_interval_max < self.retry_interval_min:
            raise ValueError("Максимум интервала ретраев меньше минимума")
        return self


# ── Hard / Soft фильтры ────────────────────────────────────────────────
class SoftWeights(BaseModel):
    level: float = Field(1.2, ge=0, le=3)
    employment: float = Field(0.8, ge=0, le=3)
    format: float = Field(0.8, ge=0, le=3)
    salary: float = Field(1.0, ge=0, le=3)
    freshness: float = Field(0.6, ge=0, le=3)


class FilterPolicy(BaseModel):
    hard_filters: list[str] = Field(default_factory=lambda: list(HARD_FILTER_KEYS))
    soft_filters: list[str] = Field(default_factory=lambda: list(SOFT_FILTER_KEYS))
    soft_weights: SoftWeights = Field(default_factory=SoftWeights)


# ── Связки: площадка + запрос → резюме и шаблон письма ──────────────────
class ResumeOption(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    name: str = Field(..., min_length=1, max_length=160)
    meta: str = Field("", max_length=240)
    active: bool = True


class LetterTemplate(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    name: str = Field(..., min_length=1, max_length=160)
    style: Literal["memorable", "neutral", "classic"] = "neutral"
    text: str = Field("", max_length=4000)
    updated_at: Optional[str] = None


class QueryBinding(BaseModel):
    id: str = Field(..., min_length=1, max_length=100)
    platform: str = Field(..., min_length=1, max_length=40)
    query: str = Field(..., min_length=1, max_length=240)
    resume_id: str = Field("", max_length=80)
    template_id: str = Field("", max_length=80)


class BindingResolution(BaseModel):
    binding_id: str = ""
    resume_id: str = ""
    resume_name: str = ""
    template_id: str = ""
    template_name: str = ""


# ── Раздельные окна парсинга/отправки с часовым поясом ─────────────────
class TimeWindow(BaseModel):
    start: str = "07:30"
    end: str = "23:00"
    days: Literal["daily", "weekdays", "weekends"] = "daily"

    @field_validator("start", "end")
    @classmethod
    def _validate_time(cls, value: str) -> str:
        value = value.strip()
        if not TIME_RE.match(value):
            raise ValueError("Время окна должно быть в формате HH:MM")
        return value


class ScheduleWindows(BaseModel):
    timezone: str = "Europe/Moscow"
    parse: TimeWindow = Field(default_factory=lambda: TimeWindow(start="07:30", end="23:00"))
    send: TimeWindow = Field(default_factory=lambda: TimeWindow(start="09:30", end="20:00", days="weekdays"))

    @field_validator("timezone")
    @classmethod
    def _validate_tz(cls, value: str) -> str:
        value = value.strip() or "UTC"
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Неизвестный часовой пояс") from exc
        return value

    @model_validator(mode="after")
    def _validate_windows(self) -> "ScheduleWindows":
        if self.parse.start == self.parse.end:
            raise ValueError("Окно фонового парсинга не может начинаться и заканчиваться в одно время")
        if self.send.start == self.send.end:
            raise ValueError("Окно отправки откликов не может начинаться и заканчиваться в одно время")
        return self


# ── Квоты по статусам ответа ───────────────────────────────────────────
class StatusQuota(BaseModel):
    enabled: bool = True
    limit: int = Field(5, ge=1, le=999)
    period: Literal["day", "week", "month"] = "week"
    used: int = Field(0, ge=0, le=9999)


class StatusQuotas(BaseModel):
    invitation: StatusQuota = Field(default_factory=lambda: StatusQuota(limit=5, period="week", used=2))
    interview: StatusQuota = Field(default_factory=lambda: StatusQuota(limit=3, period="week", used=1))
    offer: StatusQuota = Field(default_factory=lambda: StatusQuota(limit=1, period="month", used=0))
    rejection: StatusQuota = Field(default_factory=lambda: StatusQuota(limit=12, period="week", used=4))


# ── Debounce / батчинг изменений фильтров ───────────────────────────────
class BatchingConfig(BaseModel):
    enabled: bool = True
    debounce_ms: int = Field(650, ge=100, le=5000)
    max_wait_ms: int = Field(2000, ge=300, le=10000)

    @model_validator(mode="after")
    def _validate_batch_timing(self) -> "BatchingConfig":
        if self.max_wait_ms < self.debounce_ms:
            raise ValueError("max_wait_ms не может быть меньше debounce_ms")
        return self


class PlatformHealth(BaseModel):
    state: Literal["ok", "paused", "error"] = "ok"
    reason: str = ""
    checked_at: Optional[str] = None
    attempts: int = Field(0, ge=0)


class AutomationLogEntry(BaseModel):
    at: str = ""
    level: Literal["info", "ok", "warn", "err"] = "info"
    source: str = "system"
    text: str = ""


class AutomationState(BaseModel):
    rules: list[AutomationRule] = Field(default_factory=list)
    priority: list[str] = Field(default_factory=lambda: list(DEFAULT_PRIORITY))
    automation_config: AutomationConfig = Field(default_factory=AutomationConfig)
    filter_policy: FilterPolicy = Field(default_factory=FilterPolicy)
    bindings: list[QueryBinding] = Field(default_factory=list)
    resumes: list[ResumeOption] = Field(default_factory=list)
    letter_templates: list[LetterTemplate] = Field(default_factory=list)
    schedule_windows: ScheduleWindows = Field(default_factory=ScheduleWindows)
    status_quotas: StatusQuotas = Field(default_factory=StatusQuotas)
    batching: BatchingConfig = Field(default_factory=BatchingConfig)
    platform_health: dict[str, PlatformHealth] = Field(default_factory=dict)
    logs: list[AutomationLogEntry] = Field(default_factory=list, max_length=100)
    active_profile_id: str = "__default__"

    @field_validator("priority")
    @classmethod
    def _normalize_priority(cls, value: list[str]) -> list[str]:
        out: list[str] = []
        for pid in value:
            if pid in PLATFORMS and pid not in out:
                out.append(pid)
        for pid in DEFAULT_PRIORITY:
            if pid not in out:
                out.append(pid)
        return out


class AutomationStateUpdate(BaseModel):
    rules: list[AutomationRule] = Field(default_factory=list)
    priority: list[str] = Field(default_factory=lambda: list(DEFAULT_PRIORITY))
    automation_config: Optional[AutomationConfig] = None
    automationConfig: Optional[AutomationConfig] = None
    filter_policy: Optional[FilterPolicy] = None
    filterPolicy: Optional[FilterPolicy] = None
    bindings: Optional[list[QueryBinding]] = None
    resumes: Optional[list[ResumeOption]] = None
    letter_templates: Optional[list[LetterTemplate]] = None
    letterTemplates: Optional[list[LetterTemplate]] = None
    schedule_windows: Optional[ScheduleWindows] = None
    scheduleWindows: Optional[ScheduleWindows] = None
    status_quotas: Optional[StatusQuotas] = None
    statusQuotas: Optional[StatusQuotas] = None
    batching: Optional[BatchingConfig] = None
    platform_health: Optional[dict[str, PlatformHealth]] = None
    platformHealth: Optional[dict[str, PlatformHealth]] = None
    logs: list[AutomationLogEntry] = Field(default_factory=list)
    active_profile_id: str = "__default__"


# ── Профили ─────────────────────────────────────────────────────────────
class ProfileSummary(BaseModel):
    id: str
    name: str
    description: str = ""
    builtin: bool = False
    updated_at: Optional[str] = None


class ProfileList(BaseModel):
    active: str = ""
    profiles: list[ProfileSummary] = Field(default_factory=list)
    count: int = 0


class ProfileForkRequest(BaseModel):
    source_id: str = Field("", max_length=120)
    name: str = Field("", max_length=60)


class ProfileForkResponse(ProfileList):
    forked_id: str


# ── Diff и Dry-Run + trace решения ─────────────────────────────────────
class DiffReason(BaseModel):
    key: str
    label: str
    count: int = 0
    samples: list[dict[str, str]] = Field(default_factory=list)


class DiffResult(BaseModel):
    scanned: int
    new_count: int
    filtered_count: int
    overlap_count: int
    passed_count: int
    reasons: list[DiffReason] = Field(default_factory=list)
    calculated_at: str = ""
    quota_holds: list[str] = Field(default_factory=list)


class DiffRequest(BaseModel):
    filters: dict[str, Any] = Field(default_factory=dict)


class DecisionTraceStep(BaseModel):
    stage: str
    kind: Literal["base", "hard", "soft", "rule", "score", "quota", "dedup", "binding"]
    status: Literal["pass", "fail", "adjust", "info", "hold"]
    label: str
    detail: str = ""
    delta: float = 0.0


class DryRunVacancy(BaseModel):
    id: int
    title: str
    company: str
    source: str
    salary: int = 0
    score: float = 0
    base_score: float = 0
    final_score: float = 0
    soft_delta: float = 0
    level: str = "middle"
    overlap: bool = False
    decision: Literal["pass", "reject"] = "pass"
    decision_reason: str = ""
    reasons: list[str] = Field(default_factory=list)
    reason_keys: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
    trace: list[DecisionTraceStep] = Field(default_factory=list)
    binding: Optional[BindingResolution] = None


class DryRunRequest(BaseModel):
    limit: int = Field(50, ge=1, le=200)
    rules: Optional[list[AutomationRule]] = None
    priority: Optional[list[str]] = None


class DryRunResult(BaseModel):
    total: int
    passed: list[DryRunVacancy] = Field(default_factory=list)
    rejected: list[DryRunVacancy] = Field(default_factory=list)
    overlap: int = 0
    median_salary: int = 0
    ran_at: str = ""
    quota_holds: list[str] = Field(default_factory=list)


# ── Здоровье / секреты ──────────────────────────────────────────────────
class HealthCheckItem(BaseModel):
    id: str
    kind: Literal["provider", "platform"]
    label: str
    status: Literal["ok", "warn", "err"] = "warn"
    latency_ms: int = Field(0, ge=0)
    message: str = ""
    secret_masked: str = ""
    logo: Optional[str] = None
    brand: Optional[str] = None


class HealthCheckResult(BaseModel):
    at: str = ""
    items: list[HealthCheckItem] = Field(default_factory=list)
    ok: int = 0
    warnings: int = 0
    errors: int = 0


# ── История версий ──────────────────────────────────────────────────────
class VersionCreateRequest(BaseModel):
    description: str = Field("Снимок настроек", max_length=180)
    snapshot: Optional[dict[str, Any]] = None
    automation: Optional[dict[str, Any]] = None


class VersionEntry(BaseModel):
    id: str
    created_at: str
    description: str = ""
    snapshot: dict[str, Any] = Field(default_factory=dict)
    automation: dict[str, Any] = Field(default_factory=dict)


class VersionSummary(BaseModel):
    id: str
    created_at: str
    description: str = ""


class VersionList(BaseModel):
    versions: list[VersionEntry] = Field(default_factory=list)
    count: int = 0


class VersionCreateResponse(BaseModel):
    ok: bool = True
    version: VersionEntry
    versions: list[VersionEntry] = Field(default_factory=list)


class VersionRollbackRequest(BaseModel):
    pass


class VersionRollbackResponse(BaseModel):
    ok: bool = True
    version_id: str
    hub: dict[str, Any] = Field(default_factory=dict)
    automation: dict[str, Any] = Field(default_factory=dict)


# ── Валидация UI + API ──────────────────────────────────────────────────
class ValidationIssue(BaseModel):
    path: str
    section: str
    code: str
    message: str


class ValidationResult(BaseModel):
    valid: bool = True
    issues: list[ValidationIssue] = Field(default_factory=list)


# ── Pure-логика (совпадает с ui-next/settings-automation.js) ────────────
def mask_secret(value: Any) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    cleaned = re.sub(r"^[•*\s]+", "", raw)
    tail = cleaned[-4:] if len(cleaned) >= 4 else cleaned
    return "••••••••" + tail


def default_rules() -> list[AutomationRule]:
    return [
        AutomationRule(id="rule-blacklist", enabled=True, condition=RuleCondition(type="company_in_blacklist"), action="skip"),
        AutomationRule(id="rule-score", enabled=True, condition=RuleCondition(type="match_score", operator=">", value=8.5), action="priority_telegram_alert"),
        AutomationRule(id="rule-salary", enabled=True, condition=RuleCondition(type="salary", operator=">", value="median"), action="require_manual_review"),
    ]


def default_resumes() -> list[ResumeOption]:
    return [
        ResumeOption(id="resume_backend", name="Python Backend · основной", meta="Middle+ · FastAPI, Python"),
        ResumeOption(id="resume_llm", name="Python AI/LLM", meta="Senior · LLM, RAG, агенты"),
        ResumeOption(id="resume_en", name="Backend Engineer (EN)", meta="Remote / EU · английская версия"),
        ResumeOption(id="resume_contract", name="Python Contractor / ИП", meta="Контракт · проектная работа"),
    ]


def default_templates() -> list[LetterTemplate]:
    return [
        LetterTemplate(id="tpl_short", name="Короткий отклик", style="neutral", text="Здравствуйте! Увидел вакансию и откликаюсь: Python/FastAPI, опыт коммерческой разработки. Буду рад обсудить задачи команды."),
        LetterTemplate(id="tpl_llm", name="AI/LLM · акцент на RAG", style="memorable", text="Здравствуйте! Делал LLM-пайплайны и RAG-поиск на Python. Люблю доводить идеи до продакшена — расскажу о релевантных кейсах."),
        LetterTemplate(id="tpl_fastapi", name="FastAPI · практический", style="neutral", text="Здравствуйте! Пишу сервисы на FastAPI и Python, покрываю тестами и слежу за производительностью. Готов подключиться к обсуждению."),
        LetterTemplate(id="tpl_en", name="English short", style="classic", text="Hi! I am a Python backend engineer with FastAPI and cloud experience. I would be glad to discuss how I can help your team."),
    ]


def default_bindings() -> list[QueryBinding]:
    return [
        QueryBinding(id="bind-hh-python", platform="headhunter", query="Python-разработчик", resume_id="resume_backend", template_id="tpl_short"),
        QueryBinding(id="bind-hh-backend", platform="headhunter", query="Python backend developer", resume_id="resume_backend", template_id="tpl_short"),
        QueryBinding(id="bind-hh-llm", platform="headhunter", query="AI/ML backend engineer", resume_id="resume_llm", template_id="tpl_llm"),
        QueryBinding(id="bind-hh-fastapi", platform="headhunter", query="FastAPI", resume_id="resume_backend", template_id="tpl_fastapi"),
    ]


def default_automation_state() -> AutomationState:
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return AutomationState(
        rules=default_rules(),
        priority=list(DEFAULT_PRIORITY),
        automation_config=AutomationConfig(),
        filter_policy=FilterPolicy(),
        bindings=default_bindings(),
        resumes=default_resumes(),
        letter_templates=default_templates(),
        schedule_windows=ScheduleWindows(),
        status_quotas=StatusQuotas(),
        batching=BatchingConfig(),
        platform_health={
            "headhunter": PlatformHealth(state="paused", reason="выросла капча — нужна ручная проверка", checked_at=now),
            "linkedin": PlatformHealth(state="paused", reason="сменился статус сессии — требуется повторный вход", checked_at=now),
            "habr_career": PlatformHealth(state="error", reason="таймаут ответа парсера (15 000 мс)", checked_at=now),
            "llm": PlatformHealth(state="paused", reason="закончились лимиты/кредиты провайдера", checked_at=now),
            "telegram": PlatformHealth(state="ok", checked_at=now),
            "avito": PlatformHealth(state="ok", checked_at=now),
            "geekjob": PlatformHealth(state="ok", checked_at=now),
            "getmatch": PlatformHealth(state="ok", checked_at=now),
        },
        logs=[],
    )


def automation_state_to_dict(state: AutomationState) -> dict[str, Any]:
    return {
        "rules": [r.model_dump() for r in state.rules],
        "priority": list(state.priority),
        "automation_config": state.automation_config.model_dump(),
        "filter_policy": state.filter_policy.model_dump(),
        "bindings": [b.model_dump() for b in state.bindings],
        "resumes": [r.model_dump() for r in state.resumes],
        "letter_templates": [t.model_dump() for t in state.letter_templates],
        "schedule_windows": state.schedule_windows.model_dump(),
        "status_quotas": state.status_quotas.model_dump(),
        "batching": state.batching.model_dump(),
        "platform_health": {k: v.model_dump() for k, v in state.platform_health.items()},
        "logs": [l.model_dump() for l in state.logs],
        "active_profile_id": state.active_profile_id,
    }


def _median(nums: list[int]) -> int:
    arr = sorted(n for n in nums if n > 0)
    if not arr:
        return 0
    mid = len(arr) // 2
    return arr[mid] if len(arr) % 2 else round((arr[mid - 1] + arr[mid]) / 2)


def build_vacancy_pool() -> list[dict[str, Any]]:
    pool: list[dict[str, Any]] = []
    seq = 1

    def add(**kw: Any) -> None:
        nonlocal seq
        base = {
            "id": seq, "source": "headhunter", "level": "middle", "employment": "full",
            "format": "remote", "age_days": 1, "salary": 220000, "score": 8.2,
            "overlap": False, "kind": "clean",
        }
        base.update(kw)
        pool.append(base)
        seq += 1

    sources = ["headhunter", "telegram", "habr_career", "linkedin", "avito", "telegram"]
    mismatch = ["1С-разработчик", "PHP Developer", "Java Backend Developer", "Frontend React Developer", "DevOps Engineer", "Аналитик данных"]
    for i, title in enumerate(mismatch):
        add(title=title, company=f"Тестовая Компания {i + 1}", salary=150000 + i * 10000, score=7.8, source=sources[i % 6], kind="mismatch", age_days=2 + i % 3)
    clean_titles = [
        "Python Developer", "Senior Python Backend", "Python FastAPI Backend Engineer", "Python AI Engineer",
        "Python LLM Backend Engineer", "Python Platform Engineer", "Backend Python / FastAPI", "Python Data Engineer",
        "Python Microservices Developer", "AI/LLM Python Engineer", "Python Team Lead", "Backend Engineer (Python)",
        "Python Software Engineer", "ML Engineer Python",
    ]
    clean_companies = [
        "Яндекс", "VK Tech", "Ozon Tech", "Т-Банк", "Сбер Тех", "Авито Tech", "Wildberries",
        "Positive Technologies", "Kaspersky", "МТС Digital", "X5 Tech", "Райффайзен", "Selectel", "Лаборатория Касперского",
    ]
    clean_salaries = [240000, 310000, 280000, 330000, 350000, 260000, 290000, 250000, 230000, 340000, 380000, 270000, 210000, 300000]
    clean_scores = [8.1, 8.9, 8.4, 9.2, 8.7, 8.0, 8.5, 7.8, 8.3, 9.4, 8.8, 8.2, 7.7, 8.6]
    for i, title in enumerate(clean_titles):
        add(
            title=title,
            company=clean_companies[i],
            salary=clean_salaries[i],
            score=clean_scores[i],
            source="headhunter" if i < 4 else sources[(i + 1) % 6],
            level="senior" if i % 3 == 0 else "middle",
            age_days=i % 3,
            kind="clean",
        )
    add(title="Python Backend Engineer", company="Яндекс", salary=320000, score=9.1, source="headhunter", level="senior", overlap=True, age_days=0)
    add(title="Senior Python Developer", company="VK Tech", salary=300000, score=8.9, source="telegram", level="senior", overlap=True, age_days=1)
    for i in range(6):
        add(title=f"Python Developer — служба по контракту {i + 1}", company=f"ОборонТех {i + 1}", salary=280000, score=8.8, source=sources[i % 6], kind="stop", age_days=1)
    for i in range(6):
        title = ["Python Developer", "Backend Python Engineer", "Senior Python Developer"][i % 3] + " Crossover"
        add(title=title, company="Crossover", salary=260000, score=8.6, source=sources[i % 6], kind="blacklist", age_days=1)
    for i in range(10):
        add(
            title=f"{clean_titles[i % len(clean_titles)]} #{i + 1}",
            company=f"Компания {i + 1}",
            salary=120000 + i * 12000,
            score=round(4.2 + i * 0.28, 2),
            source=sources[(i + 1) % 6],
            kind="score",
            age_days=2 + i % 4,
        )
    for i in range(6):
        add(title=f"Junior Python Developer {i + 1}", company=f"Стартап {i + 1}", salary=90000 + i * 5000, score=7.9, source=sources[(i + 2) % 6], level="junior", kind="junior", age_days=1)
    for i, src in enumerate(["linkedin", "habr_career", "avito", "telegram"]):
        add(
            title=clean_titles[i],
            company=clean_companies[i],
            salary=clean_salaries[i],
            score=clean_scores[i],
            source=src,
            level="senior" if i % 3 == 0 else "middle",
            age_days=i % 3,
            kind="duplicate",
        )
    return pool


_POSITION_GENERIC = {
    "developer", "engineer", "backend", "frontend", "senior", "junior", "middle",
    "lead", "staff", "principal", "разработчик", "программист", "инженер", "бэкенд",
}


def _position_tokens(positions: list[str]) -> list[str]:
    tokens = [t for t in re.split(r"[^a-zа-яё0-9+#]+", " ".join(positions).lower()) if len(t) >= 3]
    distinctive = [t for t in tokens if t not in _POSITION_GENERIC]
    return distinctive or tokens


def _matches_positions(title: str, positions: list[str]) -> bool:
    if not positions:
        return True
    tokens = _position_tokens(positions)
    if not tokens:
        return True
    low = title.lower()
    return any(tok in low for tok in tokens)


def _find_word(text: str, words: list[Any]) -> str:
    low = text.lower()
    for raw in words or []:
        word = str(raw or "").strip().lower()
        if word and word in low:
            return str(raw)
    return ""


def resolve_binding(
    state: AutomationState, platform: str, query: str
) -> BindingResolution:
    bindings = list(state.bindings or [])
    if not bindings:
        return BindingResolution()
    low_q = str(query or "").strip().lower()
    row = next(
        (b for b in bindings if b.platform == platform and b.query.strip().lower() == low_q),
        None,
    )
    if row is None:
        patterns: list[str] = []
        if re.search(r"(^|[^a-z])llm([^a-z]|$)", low_q):
            patterns.append("llm")
        if re.search(r"(^|[^a-z])(ai|ml)([^a-z]|$)", low_q) or "ai/" in low_q or "ml/" in low_q:
            patterns.extend(["ai", "ml"])
        if "fastapi" in low_q:
            patterns.append("fastapi")
        for prefer in patterns:
            row = next((b for b in bindings if b.platform == platform and prefer in b.query.lower()), None)
            if row is None:
                row = next((b for b in bindings if prefer in b.query.lower()), None)
            if row is not None:
                break
    if row is None:
        row = next(
            (b for b in bindings if b.platform == platform and b.query.strip().lower() in low_q),
            None,
        )
    if row is None:
        row = next((b for b in bindings if b.platform == platform), None)
    if row is None:
        row = bindings[0]
    resume = next((r for r in state.resumes if r.id == row.resume_id), None)
    template = next((t for t in state.letter_templates if t.id == row.template_id), None)
    return BindingResolution(
        binding_id=row.id,
        resume_id=row.resume_id,
        resume_name=resume.name if resume else row.resume_id,
        template_id=row.template_id,
        template_name=template.name if template else row.template_id,
    )


def quota_holds(state: Optional[AutomationState]) -> list[str]:
    if state is None:
        return []
    holds: list[str] = []
    for key in STATUS_KEYS:
        quota = getattr(state.status_quotas, key, None)
        if quota and quota.enabled and quota.used >= quota.limit:
            holds.append(f"{STATUS_LABELS.get(key, key)}: {quota.used}/{quota.limit}")
    return holds


def evaluate_pool(
    items: list[dict[str, Any]],
    snapshot: dict[str, Any],
    state: Optional[AutomationState] = None,
) -> dict[str, Any]:
    """Прогнать вакансии через Hard/Soft-фильтры, правила и дедупликацию."""
    state = state or default_automation_state()
    search = snapshot.get("search") or {}
    limits = snapshot.get("limits") or {}
    platform = snapshot.get("platform") or {}
    hh_params = ((snapshot.get("hh") or {}).get("schedule") or {}).get("params") or {}
    min_score = float(limits.get("job_min_score", 7) or 0)
    only_salary = bool(search.get("only_with_salary") or hh_params.get("only_with_salary"))
    stop_words = list(search.get("title_blacklist") or [])
    company_blacklist = list(search.get("company_blacklist") or [])
    levels = list(search.get("levels") or [])
    positions = list(search.get("positions") or [])
    employment_types = list(search.get("employment_types") or [])
    selected_formats = [fmt for fmt in ("remote", "hybrid", "onsite") if search.get(fmt)]
    freshness_days = int(search.get("posted_within_days") or 0)
    weights = state.filter_policy.soft_weights
    rules = [r for r in state.rules if r.enabled]
    median_salary = _median([int(x.get("salary") or 0) for x in items])
    priorities = {pid: i for i, pid in enumerate(state.priority)}
    holds = quota_holds(state)

    reason_map: dict[str, dict[str, Any]] = {}

    def add_reason(key: str, label: str, item: dict[str, Any]) -> None:
        row = reason_map.setdefault(key, {"key": key, "label": label, "count": 0, "samples": []})
        row["count"] += 1
        if len(row["samples"]) < 3:
            row["samples"].append({"title": item["title"], "company": item["company"], "source": item["source"]})

    def eval_one(item: dict[str, Any]) -> dict[str, Any]:
        base_score = float(item.get("score") or 0)
        final_score = base_score
        why: list[dict[str, str]] = []
        notes: list[str] = []
        trace: list[DecisionTraceStep] = [
            DecisionTraceStep(
                stage="base", kind="base", status="info",
                label="Базовый Match Score", detail=f"Оценка ИИ: {base_score:.1f} / 10",
                delta=0.0,
            )
        ]

        def fail(key: str, label: str, stage: str, kind: str = "hard") -> None:
            why.append({"key": key, "label": label})
            trace.append(DecisionTraceStep(stage=stage, kind=kind, status="fail", label=label))  # type: ignore[arg-type]

        # ── Hard-фильтры ───────────────────────────────────────────────
        if positions:
            ok_pos = _matches_positions(item["title"], positions)
            if not ok_pos:
                fail("keywords", "Не по ключевым словам должности", "keywords")
            else:
                trace.append(DecisionTraceStep(stage="keywords", kind="hard", status="pass", label="Ключевые слова", detail="Должность совпала с запросом"))
        stop_hit = _find_word(item["title"], stop_words)
        if stop_hit:
            fail("stop", f"Стоп-слово в названии: «{stop_hit}»", "stop_words")
        elif stop_words:
            trace.append(DecisionTraceStep(stage="stop_words", kind="hard", status="pass", label="Стоп-слова", detail="Не найдены в названии"))
        company_hit = _find_word(item["company"], company_blacklist)
        if company_hit:
            fail("blacklist", f"Компания в чёрном списке: {company_hit}", "company_blacklist")
        elif company_blacklist:
            trace.append(DecisionTraceStep(stage="company_blacklist", kind="hard", status="pass", label="Компании-исключения", detail="Компания не в списке"))

        # Правила с действием skip — тоже Hard-отсев.
        rule_notes: list[str] = []
        for rule in rules:
            cond = rule.condition
            hit = False
            if cond.type == "company_in_blacklist":
                hit = bool(_find_word(item["company"], company_blacklist))
            elif cond.type == "match_score":
                hit = final_score > float(cond.value if isinstance(cond.value, (int, float)) else 8)
            elif cond.type == "salary":
                hit = median_salary > 0 and int(item.get("salary") or 0) > median_salary
            if not hit:
                continue
            if rule.action == "skip":
                label = "Правило → пропуск (компания в чёрном списке)"
                if cond.type == "match_score":
                    label = f"Правило → пропуск (оценка ИИ > {cond.value})"
                elif cond.type == "salary":
                    label = "Правило → пропуск (зарплата > медианы)"
                fail("rule", label, "rule_skip", "rule")
            elif rule.action == "priority_telegram_alert":
                rule_notes.append("Приоритетный алерт в Telegram")
                trace.append(DecisionTraceStep(stage="rule", kind="rule", status="adjust", label="Правило: приоритетный алерт", detail="Вакансия попадёт в приоритетный алерт Telegram"))
            else:
                rule_notes.append("На ручном разборе")
                trace.append(DecisionTraceStep(stage="rule", kind="rule", status="adjust", label="Правило: ручной разбор", detail="Отклик требует подтверждения"))

        # Если жёсткий отсев уже сработал — дальше не считаем.
        if why:
            return {
                "why": why, "notes": rule_notes, "trace": trace,
                "base_score": base_score, "final_score": final_score,
                "soft_delta": 0.0, "soft_keys": [], "decision": "reject",
                "decision_reason": why[0]["label"],
            }

        # ── Soft-фильтры: влияют на Match Score ────────────────────────
        soft_all: list[dict[str, str | float]] = []
        if levels and item.get("level") and item["level"] not in levels:
            soft_all.append({"key": "level", "label": f"Уровень «{item['level']}» не в списке", "delta": -float(weights.level)})
        if employment_types and item.get("employment") and item["employment"] not in employment_types:
            soft_all.append({"key": "employment", "label": f"Занятость «{item['employment']}» не выбрана", "delta": -float(weights.employment)})
        if selected_formats and item.get("format") and item["format"] not in selected_formats:
            soft_all.append({"key": "format", "label": f"Формат «{item['format']}» не выбран", "delta": -float(weights.format)})
        if only_salary and not int(item.get("salary") or 0) > 0:
            soft_all.append({"key": "salary", "label": "Нет зарплаты (только с вилкой)", "delta": -float(weights.salary)})
        plat_row = platform.get(item["source"]) or {}
        p_min = int(plat_row.get("salary_min", plat_row.get("min_salary", plat_row.get("salary", 0))) or 0)
        p_max = int(plat_row.get("salary_max", 0) or 0)
        if p_min > 0 and int(item.get("salary") or 0) < p_min:
            soft_all.append({"key": "salary", "label": f"Зарплата ниже минимума площадки ({p_min:,} ₽)".replace(",", " "), "delta": -float(weights.salary)})
        if p_max > 0 and int(item.get("salary") or 0) > p_max:
            soft_all.append({"key": "salary", "label": f"Зарплата выше максимума площадки ({p_max:,} ₽)".replace(",", " "), "delta": -round(float(weights.salary) * 0.75, 2)})
        hh_min = int(hh_params.get("salary") or 0)
        if hh_min > 0 and int(item.get("salary") or 0) < hh_min:
            soft_all.append({"key": "salary", "label": f"Зарплата ниже желаемой по hh ({hh_min:,} ₽)".replace(",", " "), "delta": -float(weights.salary)})
        if freshness_days > 0 and int(item.get("age_days") or 0) > freshness_days:
            soft_all.append({"key": "freshness", "label": f"Свежесть: {item.get('age_days')} дн. > {freshness_days} дн.", "delta": -float(weights.freshness)})
        for adj in soft_all:
            delta = float(adj["delta"])
            final_score = round(final_score + delta, 2)
            trace.append(DecisionTraceStep(
                stage="soft", kind="soft", status="adjust",
                label=f"Soft: {adj['label']}", detail=f"Match Score {delta:+.1f}", delta=delta,
            ))
        final_score = max(0.0, min(10.0, final_score))

        if soft_all or selected_formats or levels or employment_types or freshness_days or only_salary:
            if not soft_all:
                trace.append(DecisionTraceStep(stage="soft", kind="soft", status="pass", label="Soft-фильтры", detail="Совпадение по уровню, занятости, формату и зарплате"))

        # Порог Match Score.
        if final_score < min_score:
            if base_score < min_score:
                fail("score", f"Match Score {final_score:.1f} < порога {min_score:.1f}", "threshold", "score")
            else:
                dominant = min(soft_all, key=lambda x: float(x["delta"])) if soft_all else {"key": "score", "label": "Soft-фильтры"}
                key = str(dominant["key"])
                fail(
                    key,
                    f"Match Score {final_score:.1f} < {min_score:.1f} · soft: {dominant['label']}",
                    "threshold", "score",
                )
            return {
                "why": why, "notes": rule_notes, "trace": trace,
                "base_score": base_score, "final_score": final_score,
                "soft_delta": round(final_score - base_score, 2),
                "soft_keys": [str(a["key"]) for a in soft_all],
                "decision": "reject", "decision_reason": why[0]["label"],
            }
        trace.append(DecisionTraceStep(
            stage="threshold", kind="score", status="pass",
            label=f"Match Score {final_score:.1f} ≥ {min_score:.1f}",
            detail=("Soft изменил оценку на " + f"{final_score - base_score:+.1f}") if soft_all else "Порог пройден",
            delta=round(final_score - base_score, 2),
        ))

        # Квоты по статусам ответа.
        if holds:
            hold_text = "; ".join(holds)
            rule_notes.append(f"Квота достигнута — отправка на паузе ({hold_text})")
            trace.append(DecisionTraceStep(stage="quota", kind="quota", status="hold", label="Квоты по статусам ответа", detail=f"Достигнут лимит: {hold_text}"))
        else:
            trace.append(DecisionTraceStep(stage="quota", kind="quota", status="pass", label="Квоты по статусам ответа", detail="В пределах лимитов"))

        return {
            "why": [], "notes": rule_notes, "trace": trace,
            "base_score": base_score, "final_score": final_score,
            "soft_delta": round(final_score - base_score, 2),
            "soft_keys": [str(a["key"]) for a in soft_all],
            "decision": "pass", "decision_reason": "",
        }

    candidates: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    for item in items:
        res = eval_one(item)
        copy = dict(item)
        copy["base_score"] = res["base_score"]
        copy["final_score"] = res["final_score"]
        copy["soft_delta"] = res["soft_delta"]
        copy["trace"] = [step.model_dump() for step in res["trace"]]
        copy["decision"] = res["decision"]
        copy["decision_reason"] = res["decision_reason"]
        copy["notes"] = res["notes"]
        copy["reasons"] = [w["label"] for w in res["why"]]
        copy["reason_keys"] = [w["key"] for w in res["why"]]
        if res["why"]:
            rejected.append(copy)
            add_reason(res["why"][0]["key"], res["why"][0]["label"], item)
        else:
            candidates.append(copy)

    # Дедупликация — Hard-правило по приоритету площадок.
    candidates.sort(key=lambda x: (priorities.get(x["source"], 99), x["id"]))
    seen: dict[str, dict[str, Any]] = {}
    passed: list[dict[str, Any]] = []
    for item in candidates:
        key = re.sub(r"\s+", " ", str(item["title"]).lower()).strip() + "|" + str(item["company"]).lower().strip()
        if key in seen:
            first = seen[key]
            first_label = (PLATFORMS.get(first["source"]) or {}).get("label", first["source"])
            label = f"Дубликат: уже найдена на {first_label}"
            copy = dict(item)
            copy["decision"] = "reject"
            copy["decision_reason"] = label
            copy["reasons"] = [label]
            copy["reason_keys"] = ["duplicate"]
            copy["duplicate_of"] = first["id"]
            trace = list(item.get("trace") or [])
            trace.append(DecisionTraceStep(stage="dedup", kind="dedup", status="fail", label="Дедупликация площадок", detail=label).model_dump())
            copy["trace"] = trace
            rejected.append(copy)
            add_reason("duplicate", "Дубликат на другой площадке", item)
        else:
            seen[key] = item
            trace = list(item.get("trace") or [])
            trace.append(DecisionTraceStep(stage="dedup", kind="dedup", status="pass", label="Дедупликация площадок", detail="Вакансия уникальна среди кандидатов"))
            binding = resolve_binding(state, str(item.get("source") or ""), str(item.get("title") or ""))
            if binding.resume_id or binding.template_id:
                trace.append(DecisionTraceStep(
                    stage="binding", kind="binding", status="info",
                    label="Связка резюме и письма",
                    detail=f"Резюме: {binding.resume_name or '—'} · Шаблон: {binding.template_name or '—'}",
                ))
            item["trace"] = trace
            item["binding"] = binding.model_dump()
            item["decision"] = "pass"
            item["decision_reason"] = ""
            passed.append(item)
    return {
        "passed": passed, "rejected": rejected,
        "reason_map": reason_map, "median_salary": median_salary,
        "quota_holds": holds,
    }


def compute_diff(snapshot: dict[str, Any], state: Optional[AutomationState] = None) -> DiffResult:
    pool = build_vacancy_pool()
    res = evaluate_pool(pool, snapshot, state)
    overlap = sum(1 for x in res["passed"] if x.get("overlap"))
    reasons = [
        DiffReason(**row)
        for row in sorted(res["reason_map"].values(), key=lambda r: -int(r["count"]))
    ]
    return DiffResult(
        scanned=len(pool),
        new_count=len(res["passed"]) - overlap,
        filtered_count=len(res["rejected"]),
        overlap_count=overlap,
        passed_count=len(res["passed"]),
        reasons=reasons,
        calculated_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        quota_holds=list(res.get("quota_holds") or []),
    )


def run_dry_run(snapshot: dict[str, Any], state: Optional[AutomationState] = None, limit: int = 50) -> DryRunResult:
    pool = build_vacancy_pool()[-limit:]
    res = evaluate_pool(pool, snapshot, state)
    passed = [DryRunVacancy(**v) for v in res["passed"]]
    rejected = [DryRunVacancy(**v) for v in res["rejected"]]
    overlap = sum(1 for v in passed if v.overlap)
    return DryRunResult(
        total=len(pool),
        passed=passed,
        rejected=rejected,
        overlap=overlap,
        median_salary=res["median_salary"],
        ran_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        quota_holds=list(res.get("quota_holds") or []),
    )


def validate_snapshot(
    snapshot: dict[str, Any],
    config: Optional[AutomationConfig] = None,
    state: Optional[AutomationState] = None,
) -> ValidationResult:
    issues: list[ValidationIssue] = []
    platform = snapshot.get("platform") or {}
    for site, row in platform.items():
        if not isinstance(row, dict):
            continue
        min_v = row.get("salary_min", row.get("min_salary"))
        max_v = row.get("salary_max")
        if min_v is not None and max_v is not None and int(min_v or 0) > 0 and int(max_v or 0) > 0 and int(min_v) > int(max_v):
            issues.append(ValidationIssue(
                path=f"platform.{site}.salary_max", section=f"platform.{site}", code="salary_range",
                message=f"Зарплата «от» ({int(min_v):,} ₽) не может быть больше «до» ({int(max_v):,} ₽)".replace(",", " "),
            ))
    limits = snapshot.get("limits") or {}
    if float(limits.get("job_min_score", 0) or 0) > float(limits.get("job_suitability_score", 0) or 0):
        issues.append(ValidationIssue(
            path="limits.job_min_score", section="limits", code="score_range",
            message="Минимальный балл ИИ не может быть выше балла уверенного совпадения",
        ))
    telegram = snapshot.get("telegram") or {}
    if int(telegram.get("message_delay_min_seconds", 0) or 0) > int(telegram.get("message_delay_max_seconds", 0) or 0):
        issues.append(ValidationIssue(
            path="telegram.message_delay_max_seconds", section="telegram", code="delay_range",
            message="Максимальная пауза меньше минимальной",
        ))
    if config is not None:
        if config.retry_interval_min <= 0 or config.retry_interval_max <= 0:
            issues.append(ValidationIssue(
                path="retry_min", section="automation", code="retry_interval_empty",
                message="Пустой интервал ретраев — укажите минимум и максимум в секундах",
            ))
        elif config.retry_interval_max < config.retry_interval_min:
            issues.append(ValidationIssue(
                path="retry_max", section="automation", code="retry_interval_order",
                message="Максимум ретраев меньше минимума",
            ))
        if config.proxy_url and not PROXY_URL_RE.match(config.proxy_url):
            issues.append(ValidationIssue(
                path="proxy_url", section="automation", code="proxy_url_invalid",
                message="Некорректный URL прокси — ожидается http://, https:// или socks5://host:port",
            ))
    if state is not None:
        if state.schedule_windows.parse.start == state.schedule_windows.parse.end:
            issues.append(ValidationIssue(
                path="window_parse", section="automation", code="window_time",
                message="Окно фонового парсинга не может начинаться и заканчиваться в одно время",
            ))
        if state.schedule_windows.send.start == state.schedule_windows.send.end:
            issues.append(ValidationIssue(
                path="window_send", section="automation", code="window_time",
                message="Окно отправки откликов не может начинаться и заканчиваться в одно время",
            ))
        if state.batching.max_wait_ms < state.batching.debounce_ms:
            issues.append(ValidationIssue(
                path="batch_debounce", section="automation", code="batch_timing",
                message="Max wait батча не может быть меньше debounce",
            ))
    return ValidationResult(valid=not issues, issues=issues)
