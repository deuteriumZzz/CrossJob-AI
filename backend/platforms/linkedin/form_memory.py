"""Память агента LinkedIn: что спрашивают формы Easy Apply, какие ответы они
приняли, какие отклонили и с какой ошибкой. Растёт с каждым откликом.

output/linkedin_forms.json: нормализованный вопрос → запись. Ответы, которые
дал сам человек, лежат отдельно (learned_answers.json, общие с Кейсом) и
всегда главнее."""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from backend.browser.form_fields import norm, worth_learning
from backend.core.file_lock import state_file_lock

FILE = "linkedin_forms.json"
MAX_QUESTIONS = 600
REUSE_CONF = 80
_KEEP_BAD = 5
# Верный ответ зависит от вакансии (страна, валюта, компания): принятый
# раньше годится только как пример для ИИ, слово в слово его не повторяем.
_DEPENDS_ON_JOB = re.compile(
    r"\b(?:this|our|us|we|the (?:job|role|position|company|location))\b|"
    r"salary|compensation|expect|\brate\b|\bpay\b|authori[sz]|visa|sponsor|"
    r"relocat|commut|legally|located|\bbased\b|why|motivat|cover letter|"
    r"date|consent|privacy",
    re.I,
)


class FormMemory:
    def __init__(self, output_folder: Path):
        self.path = Path(output_folder) / FILE

    def all(self) -> dict[str, dict[str, Any]]:
        if not self.path.exists():
            return {}
        return json.loads(self.path.read_text(encoding="utf-8"))

    def _update(self, q: dict, **changes: Any) -> None:
        key = norm(q["label"])[:400]
        if not key:
            return
        with state_file_lock(self.path):
            data = self.all()
            rec = data.pop(key, None) or {"ok": 0, "bad": []}
            rec.update(
                label=q["label"][:400],
                kind=q.get("kind", "text"),
                options=(q.get("options") or [])[:40],
                at=datetime.now().astimezone().isoformat(timespec="seconds"),
            )
            bad = changes.pop("bad", None)
            if bad and bad not in rec["bad"]:
                rec["bad"] = [*rec["bad"], bad][-_KEEP_BAD:]
            rec["ok"] += changes.pop("ok", 0)
            rec.update(changes)
            data[key] = rec  # свежее — в конец, старое уходит первым
            data = dict(list(data.items())[-MAX_QUESTIONS:])
            self.path.write_text(
                json.dumps(data, ensure_ascii=False, indent=1),
                encoding="utf-8",
            )

    def accepted(self, q: dict, value: str, conf: int) -> None:
        """Форма пустила дальше с этим ответом."""
        if not worth_learning(q["label"], q.get("kind", ""), value):
            return
        self._update(q, ok=1, answer=value[:500], conf=conf, ask=False)

    def rejected(self, q: dict, value: str, error: str) -> None:
        if value and not worth_learning(q["label"], q.get("kind", ""), value):
            return
        self._update(q, bad={"value": value[:200], "error": error[:200]})

    def unknown(self, q: dict, company: str) -> None:
        """Фактов для ответа нет — спросить человека один раз."""
        self._update(q, ask=True, company=company)

    def known(self, q: dict) -> tuple[str, int, str] | None:
        """Ответ, который форма уже приняла на такой же вопрос."""
        rec = self.all().get(norm(q["label"])[:400])
        if (
            not rec
            or not rec.get("ok")
            or rec.get("conf", 0) < REUSE_CONF
            or rec["kind"] != q.get("kind")
            or q.get("type") == "textarea"
            or _DEPENDS_ON_JOB.search(q["label"])
        ):
            return None
        value = rec["answer"]
        if any(b["value"] == value for b in rec["bad"]):
            return None
        options = q.get("options") or []
        if options and not all(v in options for v in value.split(" | ")):
            return None
        return value, rec["conf"], "learned"

    def lessons(self, questions: list[dict]) -> str:
        """Опыт прошлых форм для промпта: ответы на эти вопросы и ошибки,
        на которых формы не пускали дальше (общие правила формата)."""
        data = self.all()
        lines = []
        for q in questions:
            rec = data.get(norm(q["label"])[:400])
            if rec and rec.get("ok"):
                lines.append(f"- «{rec['label']}» принят: {rec['answer']}")
        errors: dict[str, str] = {}
        for rec in reversed(list(data.values())):
            for b in rec["bad"]:
                errors.setdefault(
                    b["error"], f"«{rec['label'][:80]}»: {b['value'][:60]!r}"
                )
        lines += [
            f"- отклонено с ошибкой «{e}»: {example}"
            for e, example in list(errors.items())[:12]
        ]
        return "\n".join(lines)

    def open_questions(self, answered: dict[str, str]) -> list[dict]:
        """Вопросы, на которых агент остановился: ждут ответа человека."""
        done = {norm(k) for k in answered}
        return [
            {
                "question": rec["label"],
                "options": rec["options"],
                "company": rec.get("company", ""),
            }
            for key, rec in reversed(list(self.all().items()))
            if rec.get("ask") and key not in done
        ]
