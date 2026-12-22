from src.job import Job
from src.job_sources.platform_settings import platform_search
from src.job_sources.applied_log import max_new_per_run, seen_ids_for
from src.job_sources.blacklist_filter import passes_blacklists
from src.job_sources.block_detection import PlatformBlockedError
from src.job_sources.filters import (
    getmatch_locations,
    getmatch_period,
    getmatch_seniority,
)
from src.job_sources.filters import remote_only as remote_only_filter
from src.job_sources.filters import (
    work_formats,
)
from src.job_sources.getmatch.client import EXPERIENCE_LEVELS, GetMatchClient
from src.job_sources.preferences import effective_list
from src.logging import logger

# Сам поиск живёт здесь; реальный клик "Откликнуться" — в
# GetMatchClient.apply() (main.py вызывает его при auto_apply: true).
# Сопроводительное письмо вписывается в реальное поле на GetMatch —
# см. GetMatchClient.apply() (textarea в модалке "Откликнуться"), кроме
# случаев, когда сайт вместо модалки открывает многошаговый мастер
# анкеты без этого поля (см. _WIZARD_STEP_RE в client.py).


# ponytail: полнофразовое совпадение ("python разработчик" целиком)
# вживую нашло 0 вакансий — реальные заголовки пишут "Python-
# разработчик" (дефис, не пробел) или вовсе по-английски "Python
# Developer". Родовые слова роли ни о чём не говорят и есть почти
# везде — отбрасываем их и матчим по оставшимся словам через "или".
_GENERIC_ROLE_WORDS = frozenset(
    {
        "разработчик",
        "программист",
        "специалист",
        "инженер",
        "developer",
        "engineer",
    }
)


def _significant_words(position: str) -> list:
    words = [w.lower() for w in position.split() if len(w) >= 3]
    significant = [w for w in words if w not in _GENERIC_ROLE_WORDS]
    return significant or words


def _matches_any_position(job: Job, positions: list) -> bool:
    text = f"{job.role} {job.description}".lower()
    return any(
        word in text for position in positions for word in _significant_words(position)
    )


# ponytail: без ?q= листаем по пустой странице как стоп-сигналу (как
# GeekjobSource — see PAGES_PER_POSITION), подтверждено вживую: p=10
# за концом списка отдаёт 0 карточек, не ошибку. Потолок — на случай,
# если сайт когда-нибудь перестанет отдавать пустую страницу и
# зациклит листание.
MAX_PAGES = 5
MAX_JOBS_PER_RUN = 50


class GetMatchSource:
    def __init__(self, client: GetMatchClient):
        self.client = client

    @platform_search("getmatch")
    def search(self, preferences: dict) -> list[Job]:
        gm_preferences = preferences.get("getmatch") or {}
        specializations = gm_preferences.get("specializations") or []
        locations = getmatch_locations(preferences)
        # «Удалённо» теперь входит в locations; свой remote_only площадки
        # действует, только если общие форматы не выбраны.
        remote_only = (
            False
            if work_formats(preferences) or "search_locations" in gm_preferences
            else remote_only_filter(preferences, "getmatch")
        )
        period = getmatch_period(preferences)
        experience_levels = getmatch_seniority(preferences)
        if not experience_levels and "filter_levels" not in gm_preferences and "seniority" not in gm_preferences:
            experience_levels = [
                level for level in gm_preferences.get("experience_level") or []
                if level in EXPERIENCE_LEVELS
            ]
        # ponytail: с specializations сайт уже фильтрует сам через
        # sp= (чекбоксы "Сфера" на живой странице) — точнее и дешевле,
        # чем тащить весь общий список и грепать по словам (см.
        # _matches_any_position ниже). Без specializations — старое
        # поведение: общий список постранично + фильтр по positions
        # на нашей стороне, как у TelegramSource._matches_any для той
        # же ситуации (источник без серверного keyword-поиска).
        positions = effective_list(preferences, "getmatch", "positions")

        seen_ids: set = set()
        already_seen = seen_ids_for(preferences, "getmatch")
        max_new = min(max_new_per_run(preferences, "getmatch"), MAX_JOBS_PER_RUN)
        jobs: list[Job] = []
        for page in range(1, MAX_PAGES + 1):
            # ponytail: тот же краш посреди прогона, что чинили у
            # GeekjobSource — Chrome может умереть между driver.get()
            # (и _acquire_driver его не ловит, т.к. проверяет
            # живость драйвера ДО этого вызова, а не во время него).
            # Раньше исключение улетало наружу и хоронило весь
            # getmatch.search() целиком.
            try:
                options = {
                    "page": page,
                    "specializations": specializations,
                    "remote_only": remote_only,
                    "experience_levels": experience_levels,
                    "locations": locations,
                    "period": period,
                    "salary": str(gm_preferences.get("salary") or ""),
                }
                items = self.client.search_vacancies_api(**options)
            except PlatformBlockedError:
                raise
            except Exception as e:
                logger.exception(
                    f"getmatch.ru поиск упал на стр.{page} — "
                    f"останавливаю пагинацию, отдаю что уже нашли: {e}"
                )
                break
            if not items:
                break

            for job in items:
                if len(jobs) >= max_new:
                    return jobs
                if job.external_id in seen_ids:
                    continue
                if job.external_id in already_seen:
                    continue
                if (
                    not specializations
                    and positions
                    and not _matches_any_position(job, positions)
                ):
                    continue
                seen_ids.add(job.external_id)
                if preferences.get("only_with_salary") and not job.salary:
                    continue
                if passes_blacklists(job, preferences):
                    jobs.append(job)

        return jobs
