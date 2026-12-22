#!/usr/bin/env python3
"""Нарезка спрайт-листа Gemini_Generated_Image-12.jpeg на отдельные PNG
с прозрачностью и сборка manifest.json для assets/habr_press.

Что делает скрипт:
  * копирует фон Gemini_Generated_Image-11.jpeg в habr_press/bg_clean.png
    (исходник не изменяется);
  * находит на листе отдельные объекты, учитывая нарисованный шахматный
    фон (он вырезается по цвету/яркости, а не считается спрайтом);
  * с помощью rembg (u2net) уточняет альфу плотных объектов, а мягкие
    свечения/искры/пылинки добирает по цветовой маске (rembg их не видит);
  * обрезает каждый спрайт по непрозрачным пикселям и сохраняет PNG RGBA;
  * фильтрует шум и слишком маленькие/большие области по площади и размеру;
  * убирает почти одинаковые дубли объектов (порог настраивается,
    --keep-duplicates отключает);
  * пишет manifest.json со списком: id, file, x, y, w, h (координаты на
    исходном листе).

Требования (macOS, Python 3.11+):
    pip install "rembg[cpu]" opencv-python numpy pillow

(Если колёса numba/llvmlite не ставятся на вашу платформу, можно поставить
их бинарно: pip install --only-binary=:all: "numba==0.62.1" onnxruntime,
затем rembg.)

Запуск:
    python slice_sprites.py
    python slice_sprites.py --sheet path/to/sheet.jpg --out path/to/out
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

try:
    from rembg import new_session, remove as rembg_remove
except Exception as exc:  # noqa: BLE001
    new_session = None
    rembg_remove = None
    _REMBG_IMPORT_ERROR = exc
else:
    _REMBG_IMPORT_ERROR = None

HERE = Path(__file__).resolve().parent
ASSETS_DIR = HERE.parent
DEFAULT_SHEET = ASSETS_DIR / "Gemini_Generated_Image-12.jpeg"
DEFAULT_BG = ASSETS_DIR / "Gemini_Generated_Image-11.jpeg"

# Порог «не фон» для первичной сегментации: у нарисованного шахматного
# фона низкая насыщенность (chroma <= 2-4) и яркость ~91..98.
BG_CHROMA_MAX = 9
BG_LUMA_LOW = 72
BG_LUMA_HIGH = 115


def load_rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"))


def copy_background(src: Path, dst: Path) -> None:
    """Фон не трогаем: только конвертируем в PNG и кладём рядом."""
    if not src.exists():
        raise FileNotFoundError(f"Нет файла фона: {src}")
    Image.open(src).convert("RGB").save(dst, format="PNG")


def estimate_background_luma(img: np.ndarray) -> float:
    """Медиана яркости шахматного фона (два тона ~93 и ~96 в среднем ~94)."""
    arr = img.astype(np.int16)
    lum = arr.mean(axis=2)
    chroma = arr.max(axis=2) - arr.min(axis=2)
    neutral = (chroma <= 4) & (lum > 80) & (lum < 110)
    if neutral.sum() < 100:
        return 94.0
    return float(np.median(lum[neutral]))


def foreground_mask(img: np.ndarray, bg_luma: float) -> np.ndarray:
    """Бинарная маска объектов: всё, что не серый шахматный фон."""
    arr = img.astype(np.int16)
    lum = arr.mean(axis=2)
    chroma = arr.max(axis=2) - arr.min(axis=2)
    background = (
        (chroma <= BG_CHROMA_MAX)
        & (lum >= BG_LUMA_LOW)
        & (lum <= BG_LUMA_HIGH)
        & (np.abs(lum - bg_luma) <= 22)
    )
    fg = (~background).astype(np.uint8) * 255
    # Убираем одиночные пиксели JPEG-шума, не трогая мелкие звёздочки.
    fg = cv2.morphologyEx(
        fg, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    )
    return fg


def _runs(mask_1d: np.ndarray) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    start = None
    for i, value in enumerate(mask_1d):
        if value and start is None:
            start = i
        elif not value and start is not None:
            out.append((start, i - 1))
            start = None
    if start is not None:
        out.append((start, len(mask_1d) - 1))
    return out


def xy_cut_boxes(fg: np.ndarray, dilate_px: int = 6, min_gap: int = 3) -> list[tuple[int, int, int, int]]:
    """Рекурсивно режет лист по пустым полосам (шахматка уже вычтена).

    Перед нарезкой маска слегка раздувается, чтобы точки и звёздочки
    одного спрайта (пыль, искры, кольцо) держались вместе, а соседние
    объекты (зазор >= ~20 px) не слипались.
    """
    k = max(3, dilate_px * 2 + 1)
    dil = cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    h, w = fg.shape

    def cut(x0: int, y0: int, x1: int, y1: int) -> list[tuple[int, int, int, int]]:
        sub = dil[y0 : y1 + 1, x0 : x1 + 1] > 0
        if not sub.any():
            return []
        # 1) вертикальные пустые полосы
        cols = sub.any(axis=0)
        gaps = [
            (a, b) for a, b in _runs(~cols) if a > 0 and b < len(cols) - 1 and b - a + 1 >= min_gap
        ]
        if gaps:
            parts: list[tuple[int, int]] = []
            prev = 0
            for a, b in gaps:
                if a > prev:
                    parts.append((prev, a - 1))
                prev = b + 1
            if prev < len(cols):
                parts.append((prev, len(cols) - 1))
            if len(parts) > 1:
                out: list[tuple[int, int, int, int]] = []
                for a, b in parts:
                    out.extend(cut(x0 + a, y0, x0 + b, y1))
                return out
        # 2) горизонтальные пустые полосы
        rows = sub.any(axis=1)
        gaps = [
            (a, b) for a, b in _runs(~rows) if a > 0 and b < len(rows) - 1 and b - a + 1 >= min_gap
        ]
        if gaps:
            parts = []
            prev = 0
            for a, b in gaps:
                if a > prev:
                    parts.append((prev, a - 1))
                prev = b + 1
            if prev < len(rows):
                parts.append((prev, len(rows) - 1))
            if len(parts) > 1:
                out = []
                for a, b in parts:
                    out.extend(cut(x0, y0 + a, x1, y0 + b))
                return out
        # 3) ужимаем до реальных пикселей маски
        ys, xs = np.where(fg[y0 : y1 + 1, x0 : x1 + 1] > 0)
        if len(xs) == 0:
            return []
        return [
            (
                int(x0 + xs.min()),
                int(y0 + ys.min()),
                int(xs.max() - xs.min() + 1),
                int(ys.max() - ys.min() + 1),
            )
        ]

    return cut(0, 0, w - 1, h - 1)


def rembg_alpha(crop_rgb: np.ndarray, session) -> np.ndarray | None:
    """Альфа от rembg (0..1) или None, если модель недоступна/упала."""
    if session is None or rembg_remove is None:
        return None
    try:
        result = rembg_remove(Image.fromarray(crop_rgb), session=session, alpha_matting=False, post_process_mask=False)
    except Exception:  # noqa: BLE001
        return None
    arr = np.asarray(result.convert("RGBA"))
    return arr[:, :, 3].astype(np.float32) / 255.0


def build_alpha(crop_rgb: np.ndarray, bg_luma: float, r_alpha: np.ndarray | None, allow_sat_rule: bool) -> tuple[np.ndarray, np.ndarray]:
    """Гибридная матта: rembg для плотных объектов + цветовая маска для
    свечений/пыли. Возвращает (alpha float 0..1, rgb float после
    восстановления цвета краёв)."""
    c = crop_rgb.astype(np.float32)
    cmin = c.min(axis=2)
    cmax = c.max(axis=2)
    lum = c.mean(axis=2)
    chroma = cmax - cmin

    # Насколько пиксель светлее/цветнее фона (свечения, искры, белый лист)
    pos = np.maximum(0.0, cmax - bg_luma)
    # Насколько темнее фона (силуэт оператора, тёмный металл)
    dark = np.maximum(0.0, bg_luma - cmin)
    a_color = np.maximum(
        np.clip((pos - 4.0) / 62.0, 0.0, 1.0),
        np.clip((dark - 6.0) / 48.0, 0.0, 1.0),
    )
    if allow_sat_rule:
        # Если rembg нет: насыщенные плотные заливки (бирюзовые карточки,
        # тёмный металл) считаем непрозрачными.
        a_color = np.where((chroma > 26) & (lum < 150), 1.0, a_color)

    if r_alpha is not None:
        fg_r = r_alpha > 0.2
        non_bg = (pos > 6) | (dark > 6) | (chroma > 6)
        total_r = int(fg_r.sum())
        valid = total_r >= max(24, int(0.004 * r_alpha.size))
        if valid:
            # rembg, который «оставил» шахматный фон целиком (пыль/звёзды) —
            # не доверяем ему и берём цветовую матту.
            nonbg_frac = float((non_bg & fg_r).sum()) / max(1, total_r)
            valid = nonbg_frac >= 0.35
        if valid:
            gate = np.clip((np.maximum(pos, dark) - 6.0) / 6.0, 0.0, 1.0)
            inside = cv2.erode(
                (r_alpha > 0.6).astype(np.uint8),
                cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)),
            ).astype(bool)
            a_r = r_alpha * np.where(inside, 1.0, gate)
        else:
            a_r = np.zeros_like(r_alpha)
    else:
        a_r = np.zeros_like(a_color)

    alpha = np.clip(np.maximum(a_color, a_r), 0.0, 1.0)
    alpha[alpha < 0.035] = 0.0

    # Убираем одиночные шумовые пиксели (но не настоящие мелкие пылинки).
    support = (alpha > 0.06).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(support, 8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 5:
            alpha[labels == i] = 0.0

    # Восстанавливаем цвет краёв: C = a*F + (1-a)*B -> F = B + (C-B)/a
    a3 = np.maximum(alpha, 1e-3)[..., None]
    unprem = bg_luma + (c - bg_luma) / a3
    rgb = np.where(alpha[..., None] >= 0.995, c, unprem)
    rgb = np.clip(rgb, 0.0, 255.0)
    rgb[alpha <= 0] = 0.0
    return alpha, rgb


def sprite_feature(rgba: np.ndarray) -> np.ndarray:
    """Нормализованный дескриптор для поиска почти одинаковых дублей."""
    a = rgba[:, :, 3].astype(np.float32) / 255.0
    rgb = rgba[:, :, :3].astype(np.float32)
    # композит на тёмном фоне, чтобы форма и цвет влияли одинаково
    comp = rgb * a[..., None] + 18.0 * (1.0 - a[..., None])
    gray = comp.mean(axis=2).astype(np.float32)
    small = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA)
    small -= small.mean()
    std = float(small.std())
    if std < 1e-6:
        return np.zeros(32 * 32, dtype=np.float32)
    return (small / std).ravel()


def similarity(f1: np.ndarray, f2: np.ndarray) -> float:
    return float(np.dot(f1, f2) / f1.size)


def process(
    sheet_path: Path,
    bg_path: Path,
    out_dir: Path,
    model: str = "u2net",
    min_area: int = 250,
    min_size: int = 20,
    max_area_ratio: float = 0.25,
    max_side_ratio: float = 0.7,
    dedupe_threshold: float = 0.94,
    keep_duplicates: bool = False,
    use_rembg: bool = True,
    pad: int = 8,
) -> dict:
    if not sheet_path.exists():
        raise FileNotFoundError(f"Нет спрайт-листа: {sheet_path}")
    out_dir.mkdir(parents=True, exist_ok=True)
    sprites_dir = out_dir / "sprites"
    sprites_dir.mkdir(parents=True, exist_ok=True)
    for old in sprites_dir.glob("*.png"):
        old.unlink()

    img = load_rgb(sheet_path)
    h_img, w_img = img.shape[:2]
    bg_luma = estimate_background_luma(img)
    fg = foreground_mask(img, bg_luma)
    boxes = xy_cut_boxes(fg)

    # Чтение сверху-вниз, слева-направо
    boxes.sort(key=lambda b: (b[1], b[0]))

    session = None
    if use_rembg and new_session is not None:
        try:
            session = new_session(model)
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] rembg недоступен ({exc}); работаем цветовой маттой", file=sys.stderr)
            session = None
    elif use_rembg and new_session is None:
        print(f"[warn] rembg не импортирован ({_REMBG_IMPORT_ERROR}); цветовая матта", file=sys.stderr)

    t0 = time.time()
    entries: list[dict] = []
    feats: list[np.ndarray] = []
    skipped: list[str] = []

    for idx, (bx, by, bw, bh) in enumerate(boxes, 1):
        # Немного контекста вокруг, чтобы не срезать свечение на краю
        x0 = max(0, bx - pad)
        y0 = max(0, by - pad)
        x1 = min(w_img, bx + bw + pad)
        y1 = min(h_img, by + bh + pad)
        crop = img[y0:y1, x0:x1]

        r_alpha = rembg_alpha(crop, session)
        alpha, rgb = build_alpha(crop, bg_luma, r_alpha, allow_sat_rule=(session is None))

        # Точная обрезка по ненулевой альфе
        ys, xs = np.where(alpha > 0.04)
        if len(xs) == 0:
            skipped.append(f"#{idx}: пусто")
            continue
        tx0, tx1 = int(xs.min()), int(xs.max()) + 1
        ty0, ty1 = int(ys.min()), int(ys.max()) + 1
        alpha_t = alpha[ty0:ty1, tx0:tx1]
        rgb_t = rgb[ty0:ty1, tx0:tx1]
        w, h = tx1 - tx0, ty1 - ty0
        gx, gy = x0 + tx0, y0 + ty0

        # Фильтр по площади и размеру
        opaque = alpha_t > 0.08
        area = int(opaque.sum())
        bbox_area = w * h
        coverage = area / max(1, bbox_area)
        reason = None
        if area < min_area:
            reason = f"малая площадь {area}px"
        elif min(w, h) < min_size:
            reason = f"малый размер {w}x{h}"
        elif bbox_area > max_area_ratio * w_img * h_img or max(w, h) > max_side_ratio * max(w_img, h_img):
            reason = f"слишком большая область {w}x{h}"
        elif coverage < 0.004:
            reason = f"почти пусто (покрытие {coverage:.4f})"
        if reason:
            skipped.append(f"#{idx} {gx},{gy} {w}x{h}: {reason}")
            continue

        rgba = np.dstack([rgb_t, alpha_t * 255.0]).round().astype(np.uint8)
        feat = sprite_feature(rgba)
        dup_of = None
        if not keep_duplicates and dedupe_threshold < 1.0:
            for j, prev in enumerate(feats):
                if similarity(feat, prev) >= dedupe_threshold:
                    dup_of = entries[j]["id"]
                    break
        if dup_of:
            skipped.append(f"#{idx} {gx},{gy} {w}x{h}: дубль {dup_of}")
            continue

        file_rel = f"sprites/sprite_{len(entries) + 1:02d}.png"
        Image.fromarray(rgba).save(out_dir / file_rel, optimize=True)
        entries.append(
            {
                "id": f"sprite_{len(entries) + 1:02d}",
                "file": file_rel,
                "x": int(gx),
                "y": int(gy),
                "w": int(w),
                "h": int(h),
            }
        )
        feats.append(feat)

    copy_background(bg_path, out_dir / "bg_clean.png")

    manifest = {
        "version": 1,
        "source": sheet_path.name,
        "image": {"width": int(w_img), "height": int(h_img)},
        "background": "bg_clean.png",
        "sprites_dir": "sprites",
        "count": len(entries),
        "sprites": entries,
    }
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(f"Спрайт-лист: {sheet_path.name} ({w_img}x{h_img}), фон {bg_luma:.1f}")
    print(f"Найдено областей: {len(boxes)}; сохранено спрайтов: {len(entries)}; пропущено: {len(skipped)}")
    for line in skipped:
        print("  пропуск:", line)
    print(f"Готово за {time.time() - t0:.1f} с -> {out_dir}")
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Нарезка спрайт-листа Gemini в PNG с альфой + manifest.json")
    parser.add_argument("--sheet", type=Path, default=DEFAULT_SHEET, help="спрайт-лист (JPEG)")
    parser.add_argument("--background", type=Path, default=DEFAULT_BG, help="исходный фон (JPEG), копируется в bg_clean.png")
    parser.add_argument("--out", type=Path, default=HERE, help="папка результата (по умолчанию habr_press)")
    parser.add_argument("--model", default="u2net", help="модель rembg (по умолчанию u2net)")
    parser.add_argument("--no-rembg", action="store_true", help="не использовать rembg, только цветовая матта")
    parser.add_argument("--min-area", type=int, default=250, help="минимальная площадь непрозрачных пикселей")
    parser.add_argument("--min-size", type=int, default=20, help="минимальная сторона bbox в px")
    parser.add_argument("--max-area-ratio", type=float, default=0.25, help="максимальная доля площади листа для одного спрайта")
    parser.add_argument("--dedupe-threshold", type=float, default=0.94, help="порог схожести дублей (0..1; 1 — не убирать)")
    parser.add_argument("--keep-duplicates", action="store_true", help="оставлять дубли объектов")
    args = parser.parse_args(argv)

    process(
        sheet_path=args.sheet,
        bg_path=args.background,
        out_dir=args.out,
        model=args.model,
        min_area=args.min_area,
        min_size=args.min_size,
        max_area_ratio=args.max_area_ratio,
        dedupe_threshold=args.dedupe_threshold,
        keep_duplicates=args.keep_duplicates,
        use_rembg=not args.no_rembg,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
