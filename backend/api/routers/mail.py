"""Почта: настройки, проверка, тестовое письмо."""

from __future__ import annotations

import smtplib
import socket
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.context import AppContext, get_ctx
from backend.api.services.ai import mask_api_key
from backend.api.services.background import (
    reply_check_state,
    start_reply_check,
)
from backend.core.config_editor import (
    set_list_field,
    set_source_field,
    set_top_level_field,
)
from backend.core.config_validator import ConfigValidator
from backend.outreach import mail_guard
from backend.outreach.campaign import CampaignStore
from backend.outreach.email_channel import build_message, send_email
from backend.resume.routing import resolve_resume

router = APIRouter()


class OutreachSettings(BaseModel):
    email_address: Optional[str] = None
    email_app_password: Optional[str] = None
    hunter_api_key: Optional[str] = None
    email_daily_limit: Optional[int] = None
    warmup: Optional[bool] = None
    auto_send: Optional[bool] = None
    bounce_stop: Optional[int] = None
    send_from: Optional[int] = None
    send_to: Optional[int] = None
    send_hours_enabled: Optional[bool] = None
    weekdays_only: Optional[bool] = None
    follow_up_days: Optional[int] = None
    letter_instructions: Optional[str] = None
    skip_us_only: Optional[bool] = None
    skip_europe_only: Optional[bool] = None
    candidate_telegram: Optional[str] = None
    candidate_whatsapp: Optional[str] = None
    candidate_linkedin: Optional[str] = None


@router.get("/api/settings/outreach")
def get_outreach_settings(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Всё про контакты HR и письма в одном месте — вместо правки
    secrets.yaml/work_preferences.yaml руками. Пароль и ключ не
    отдаются, только маска."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    email = secrets.get("email") or {}
    excluded = ctx.config.get("excluded_remote_regions", ["us_only"])
    hunter = secrets.get("hunter_api_key") or ""
    return {
        "email_address": email.get("address") or "",
        "email_connected": bool(
            email.get("address") and email.get("app_password")
        ),
        "hunter_preview": mask_api_key(hunter) if hunter else "",
        **{
            k: v
            for k, v in mail_guard.settings(ctx.config).items()
            if k != "daily_limit"
        },
        "email_daily_limit": mail_guard.settings(ctx.config)["daily_limit"],
        "mail_plan": mail_guard.plan(ctx.config, ctx.output_folder),
        "auto_send": bool((ctx.config.get("direct") or {}).get("auto_send")),
        "follow_up_days": int(
            (ctx.config.get("telegram") or {}).get("follow_up_days", 7)
        ),
        "letter_instructions": (ctx.config.get("direct") or {}).get(
            "letter_instructions", ""
        )
        or "",
        "skip_us_only": "us_only" in (excluded or []),
        "skip_europe_only": "europe_only" in (excluded or []),
        "candidate_telegram": (ctx.config.get("direct") or {}).get(
            "candidate_telegram", ""
        ),
        "candidate_whatsapp": (ctx.config.get("direct") or {}).get(
            "candidate_whatsapp", ""
        ),
        "candidate_linkedin": (ctx.config.get("direct") or {}).get(
            "candidate_linkedin", ""
        ),
        # Тот же явный "автовыбор резюме", что уже показан на вкладке
        # Telegram-парсера — здесь его не было, хотя роутинг email_ru/
        # email_en настраивается в том же «Мои резюме» и работает
        # точно так же (resolve_resume).
        "resume_route_ru": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "email", True)
        ),
        "resume_route_en": (lambda r: r.name if r else "")(
            resolve_resume(ctx.config, "email", False)
        ),
    }


@router.post("/api/settings/outreach")
def post_outreach_settings(
    body: OutreachSettings, ctx: AppContext = Depends(get_ctx)
) -> dict:
    prefs = ctx.config_file
    if body.email_address is not None:
        set_source_field(
            ctx.secrets_file,
            "email",
            "address",
            body.email_address.strip(),
            quote=True,
        )
    if body.email_app_password:
        # Пароль приложения Google показывается блоками с пробелами.
        set_source_field(
            ctx.secrets_file,
            "email",
            "app_password",
            body.email_app_password.replace(" ", ""),
            quote=True,
        )
        # Новый пароль — снимаем стоп «Gmail не принял пароль» с рассылок.
        store = CampaignStore(ctx.output_folder)
        for cid, campaign in store.all().items():
            if campaign.get("error"):
                store.update(cid, error="", alerted="")
    if body.hunter_api_key:
        set_top_level_field(
            ctx.secrets_file, "hunter_api_key", body.hunter_api_key.strip()
        )
    if body.email_daily_limit is not None:
        set_source_field(
            prefs,
            "direct",
            "email_daily_limit",
            min(300, max(1, body.email_daily_limit)),
        )
    if body.warmup is not None:
        set_source_field(prefs, "direct", "warmup", body.warmup)
    if body.auto_send is not None:
        set_source_field(prefs, "direct", "auto_send", body.auto_send)
    if body.bounce_stop is not None:
        set_source_field(
            prefs,
            "direct",
            "bounce_stop",
            min(mail_guard.BOUNCE_STOP_MAX, max(1, body.bounce_stop)),
        )
    if body.weekdays_only is not None:
        set_source_field(prefs, "direct", "weekdays_only", body.weekdays_only)
    if body.send_hours_enabled is not None:
        set_source_field(
            prefs, "direct", "send_hours_enabled", body.send_hours_enabled
        )
    if (
        body.send_from is not None
        and body.send_to is not None
        and 0 <= body.send_from < body.send_to <= 24
    ):
        set_source_field(prefs, "direct", "send_from", body.send_from)
        set_source_field(prefs, "direct", "send_to", body.send_to)
    if body.follow_up_days is not None:
        # Одна настройка на оба канала: Telegram-диалоги и письма.
        days = max(0, body.follow_up_days)
        set_source_field(prefs, "telegram", "follow_up_days", days)
        set_source_field(prefs, "direct", "follow_up_days", days)
    if body.letter_instructions is not None:
        set_source_field(
            prefs,
            "direct",
            "letter_instructions",
            body.letter_instructions.strip()[:2000],
            quote=True,
        )
    if body.skip_us_only is not None or body.skip_europe_only is not None:
        current = get_outreach_settings(ctx)
        regions = [
            region
            for region, on in (
                (
                    "us_only",
                    (
                        body.skip_us_only
                        if body.skip_us_only is not None
                        else current["skip_us_only"]
                    ),
                ),
                (
                    "europe_only",
                    (
                        body.skip_europe_only
                        if body.skip_europe_only is not None
                        else current["skip_europe_only"]
                    ),
                ),
            )
            if on
        ]
        set_list_field(prefs, "excluded_remote_regions", regions)
    # Необязательные контакты кандидата для подписи писем компаниям —
    # только то, что человек сам вписал; LLM их не придумывает
    # (см. build_contact_footer в outreach/message_writer.py).
    if body.candidate_telegram is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_telegram",
            body.candidate_telegram.strip(),
        )
    if body.candidate_whatsapp is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_whatsapp",
            body.candidate_whatsapp.strip(),
        )
    if body.candidate_linkedin is not None:
        set_source_field(
            prefs,
            "direct",
            "candidate_linkedin",
            body.candidate_linkedin.strip(),
        )
    ctx.reload_config()
    return get_outreach_settings(ctx)


class MailCheck(BaseModel):
    address: Optional[str] = None
    app_password: Optional[str] = None


_MAIL_ERRORS = {
    "auth": "Gmail не принял пароль — нужен пароль приложения из 16 букв, а не пароль от почты",
    "imap_off": "В Gmail выключен IMAP — включите его в настройках Gmail → «Пересылка и POP/IMAP»",
    "net": "Нет связи с сервером Gmail — проверьте интернет и попробуйте ещё раз",
}


@router.post("/api/mail/replies/check")
def post_mail_replies_check(ctx: AppContext = Depends(get_ctx)) -> dict:
    """«Проверить ответы сейчас» в карточке «Почта»."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
    if not (secrets.get("address") and secrets.get("app_password")):
        raise HTTPException(400, "Сначала подключите почту")
    return {"started": start_reply_check(ctx), **reply_check_state(ctx)}


@router.post("/api/mail/check")
def post_mail_check(
    body: MailCheck, ctx: AppContext = Depends(get_ctx)
) -> dict:
    """Шаг «Проверка» в подключении почты: входим в отправку и в ящик, не
    отправляя писем. Новые адрес и пароль сохраняем, только если вход
    удался, — неверный пароль не затирает рабочий."""
    from backend.outreach import email_channel

    saved = ConfigValidator.load_yaml(ctx.secrets_file).get("email") or {}
    address = (body.address or saved.get("address") or "").strip()
    password = (
        (body.app_password or "").replace(" ", "")
        or saved.get("app_password")
        or ""
    )
    if not address or "@" not in address:
        raise HTTPException(400, "Укажите адрес Gmail")
    if not password:
        raise HTTPException(400, "Вставьте пароль приложения")
    result = email_channel.check_login(
        {"address": address, "app_password": password}
    )
    ok = not any(result.values())
    if ok and (body.address or body.app_password):
        post_outreach_settings(
            OutreachSettings(
                email_address=address, email_app_password=password
            ),
            ctx,
        )
    return {
        "ok": ok,
        "address": address,
        "steps": [
            {"key": key, "ok": not err, "error": _MAIL_ERRORS.get(err, "")}
            for key, err in result.items()
        ],
    }


@router.post("/api/settings/outreach/test-email")
def post_test_email(ctx: AppContext = Depends(get_ctx)) -> dict:
    """Проверка почты: вход по паролю приложения и письмо самому себе."""
    secrets = ConfigValidator.load_yaml(ctx.secrets_file)
    credentials = secrets.get("email") or {}
    if not credentials.get("address") or not credentials.get("app_password"):
        raise HTTPException(400, "Сначала укажите адрес и пароль приложения")
    try:
        send_email(
            credentials,
            build_message(
                credentials["address"],
                credentials["address"],
                "CrossJob-AI: проверка почты",
                "Почта подключена — письма HR будут уходить с этого адреса.",
            ),
        )
    # Раньше любая ошибка отдавалась текстом самого исключения — для
    # неверного пароля это был бы сырой ответ SMTP-сервера ("535, b'5.7.8
    # Username and Password not accepted...'"), для сети — traceback
    # socket. Оба самых частых случая — своим текстом, остальное (редкое)
    # — как раньше, тем же сообщением.
    except smtplib.SMTPAuthenticationError:
        raise HTTPException(
            401,
            "Gmail не принял пароль приложения — проверьте, что "
            "скопировали все 16 символов без пробелов и что это "
            "именно пароль приложения (myaccount.google.com/"
            "apppasswords), а не обычный пароль от почты.",
        )
    except (smtplib.SMTPConnectError, socket.gaierror, TimeoutError, OSError):
        raise HTTPException(
            502,
            "Не удалось подключиться к серверу Gmail — проверьте "
            "интернет-соединение и попробуйте ещё раз.",
        )
    except Exception as e:
        raise HTTPException(502, f"Не удалось отправить: {e}")
    return {"ok": True}
