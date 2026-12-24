"""История откликов: показ в терминале и выгрузка в файл."""

import base64
from pathlib import Path

import inquirer

from backend.browser.chrome import HTML_to_PDF, init_browser
from backend.jobs.applied_log import AppliedLog


def show_application_history(parameters: dict):
    """
    Спрашивает необязательную строку поиска по компании/названию
    и печатает подходящие отправленные заявки (компания, название,
    ссылка, дата, сопроводительное письмо).
    """
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")

    report_path = output_folder / "applications.html"
    if report_path.exists():
        print(f"Full report (open in a browser): {report_path}\n")

    answer = inquirer.prompt(
        [
            inquirer.Text(
                "query",
                message="Search by company/title (leave blank for all)",
            )
        ]
    )
    query = (answer or {}).get("query") or ""

    entries = applied_log.find_by_company(query)
    if not entries:
        print("No matching applications found.")
        return

    for entry in entries:
        print(
            f"\n{entry['applied_at']} [{entry['status']}] "
            f"{entry['company']} — {entry['title']}"
        )
        print(f"  {entry['link']}")
        print(f"  Cover letter: {entry['cover_letter'][:200]}...")


def export_application_history(parameters: dict):
    """Экспортирует всю историю заявок в TXT или PDF для
    оффлайн-архива — TXT это просто текстовый дамп, а PDF
    переиспользует уже отрендеренный HTML-отчёт через
    HTML_to_PDF на Selenium, вместо добавления новой
    зависимости."""
    output_folder: Path = parameters["outputFileDirectory"]
    applied_log = AppliedLog(output_folder / "applied_log.json")
    entries = applied_log.find_by_company("")
    if not entries:
        print("No applications to export.")
        return

    answer = inquirer.prompt(
        [
            inquirer.List(
                "format", message="Export format", choices=["TXT", "PDF"]
            ),
        ]
    )
    export_format = (answer or {}).get("format")
    if not export_format:
        return

    if export_format == "TXT":
        lines = [
            f"{e['applied_at']} [{e['status']}] {e['source']} — "
            f"{e['company']} — {e['title']}\n"
            f"  Salary: {e.get('salary') or '-'}\n"
            f"  Company site: {e.get('company_url') or '-'}\n"
            f"  Link: {e['link']}\n"
            for e in entries
        ]
        out_path = output_folder / "applications_export.txt"
        out_path.write_text("\n".join(lines), encoding="utf-8")
    else:
        html_content = (output_folder / "applications.html").read_text(
            encoding="utf-8"
        )
        driver = init_browser()
        try:
            pdf_base64 = HTML_to_PDF(html_content, driver)
        finally:
            driver.quit()
        out_path = output_folder / "applications_export.pdf"
        out_path.write_bytes(base64.b64decode(pdf_base64))

    print(f"Exported: {out_path}")
