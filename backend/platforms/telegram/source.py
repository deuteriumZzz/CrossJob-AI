import re
from datetime import datetime, timedelta, timezone

from backend.jobs.filters import posted_within_days
from backend.jobs.job import Job
from backend.jobs.preferences import effective_list
from backend.platforms.telegram.client import (
    TelegramSourceClient,
    normalize_channel,
)
from backend.platforms.telegram.mapping import telegram_message_to_job
from backend.platforms.telegram.post_filter import (
    CANDIDATE_SELF_POST_MARKERS,
    default_keywords,
)

# ponytail: фиксированное число сообщений на канал вместо обхода всей
# истории, увеличить, если это перестанет давать достаточно постов.
MESSAGES_PER_CHANNEL_DEFAULT = 100

# Без ограничения по свежести messages_per_channel листает вглубь
# истории канала с редкими постами и легко доносит до пользователя
# вакансию месячной давности — писать по такой автору уже поздно
# (закрыта). limit по количеству сообщений остаётся (не листать канал
# целиком), но каждый пост дополнительно проверяется по дате.
MAX_POST_AGE_DAYS_DEFAULT = 7


# «Только с зарплатой»: в посте есть сумма — число рядом с валютой или «к»
_SALARY = re.compile(
    r"\d[\d\s.,]*\s*(?:k|к|тыс|000|₽|руб|rub|\$|usd|€|eur|usdt)|(?:\$|€|₽)\s*\d",
    re.I,
)


def _matches_any(text_lower: str, terms: list) -> bool:
    return any(term.lower() in text_lower for term in terms)


def passes_telegram_filters(text: str, preferences: dict) -> bool:
    """У постов нет структурированных полей company/title/location,
    поэтому чёрные списки и разрешённые локации сверяются со всем
    текстом сообщения целиком, а не по отдельным полям (в отличие от
    passes_blacklists).

    Стоп-слова — те же, что у постоянного шлюза (свои watch_stop_words +
    встроенные CANDIDATE_SELF_POST_MARKERS): иначе посты «ищу работу»,
    отсеянные шлюзом, проходили бы через поиск по расписанию."""
    text_lower = text.lower()

    stop_words = [
        *((preferences.get("telegram") or {}).get("watch_stop_words") or []),
        *CANDIDATE_SELF_POST_MARKERS,
    ]
    if _matches_any(text_lower, [s for s in stop_words if s.strip()]):
        return False
    if _matches_any(text_lower, preferences.get("company_blacklist", [])):
        return False
    if _matches_any(text_lower, preferences.get("title_blacklist", [])):
        return False
    if _matches_any(text_lower, preferences.get("location_blacklist", [])):
        return False

    if preferences.get("only_with_salary") and not _SALARY.search(text):
        return False

    locations = effective_list(preferences, "telegram", "locations")
    if locations and not _matches_any(text_lower, locations):
        return False

    return True


class TelegramSource:
    def __init__(self, client: TelegramSourceClient):
        self.client = client

    def search(self, preferences: dict) -> list[Job]:
        telegram_preferences = preferences.get("telegram") or {}
        # Те же слова, что у постоянного шлюза (start_telegram_watcher):
        # поле «Ключевые слова», иначе значимые слова из должностей.
        keywords = telegram_preferences.get("watch_keywords") or (
            default_keywords(
                effective_list(preferences, "telegram", "positions")
            )
        )
        channels = [
            normalize_channel(c)
            for c in telegram_preferences.get("channels", [])
        ]
        limit = telegram_preferences.get(
            "messages_per_channel", MESSAGES_PER_CHANNEL_DEFAULT
        )
        # «Опубликовано за» из «Общих» главнее своего срока Telegram
        max_age_days = posted_within_days(
            preferences
        ) or telegram_preferences.get(
            "max_post_age_days", MAX_POST_AGE_DAYS_DEFAULT
        )
        oldest_allowed = datetime.now(timezone.utc) - timedelta(
            days=max_age_days
        )

        jobs: list[Job] = []
        for channel in channels:
            for message in self.client.iter_channel_messages(
                channel, limit=limit
            ):
                if message.date and message.date < oldest_allowed:
                    continue
                text = (message.text or "").strip()
                if not text:
                    continue
                text_lower = text.lower()
                if keywords and not _matches_any(text_lower, keywords):
                    continue
                if not passes_telegram_filters(text, preferences):
                    continue

                jobs.append(telegram_message_to_job(channel, message))

        return jobs
