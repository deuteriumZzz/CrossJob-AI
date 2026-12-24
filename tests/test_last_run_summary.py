"""Итог захода площадки виден в интерфейсе, даже когда новых вакансий нет."""

import json
from datetime import datetime

from backend.api import context
from backend.jobs import run_summary
from backend.jobs.applied_log import AppliedLog


def test_zero_new_run_is_recorded_and_served_in_status(client):
    ctx = context.get_ctx()
    run_summary.log_funnel_summary(
        "geekjob",
        AppliedLog(ctx.output_folder / "applied_log.json"),
        0,
        0,
        datetime.now().astimezone(),
        ctx.config,
    )

    saved = json.loads(
        (ctx.output_folder / ".last_run_summary.json").read_text(
            encoding="utf-8"
        )
    )
    assert saved["geekjob"]["new"] == 0 and saved["geekjob"]["applied"] == 0

    sources = {
        s["name"]: s for s in client.get("/api/status").json()["sources"]
    }
    assert sources["geekjob"]["last_summary"]["new"] == 0
