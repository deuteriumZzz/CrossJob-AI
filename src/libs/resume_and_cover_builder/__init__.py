__version__ = "0.1"

# Реэкспорт для main.py (`from ... import ResumeFacade, ...`). Импорт — по
# первому обращению: иначе любой `...resume_and_cover_builder.anti_ai_rules`
# (короткие процессы hh, ai_config) тянул langchain и openai — ~2 с на запуск.
__all__ = ["ResumeFacade", "ResumeGenerator", "StyleManager"]
_WHERE = {"ResumeFacade": ".resume_facade", "ResumeGenerator": ".resume_generator", "StyleManager": ".style_manager"}


def __getattr__(name):
    if name in _WHERE:
        from importlib import import_module

        return getattr(import_module(_WHERE[name], __name__), name)
    raise AttributeError(name)
