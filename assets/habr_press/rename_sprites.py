#!/usr/bin/env python3
"""Безопасное переименование спрайтов Habr Press по rename_map.json.

По умолчанию (и с флагом --dry-run) скрипт только печатает план и ничего не
меняет на диске. Реальное переименование выполняется только с флагом --apply.

Особенности:
  * ключи карты — канонические имена Sprite_1.png..Sprite_N.png; если в папке
    файлы называются иначе (например, sprite_01.png от slice_sprites.py),
    скрипт сопоставляет их по номеру;
  * до любых изменений проверяются дубли целей, занятые имена, отсутствующие
    исходники и регистронезависимые коллизии (APFS/HFS+ на macOS);
  * переименование идёт в два этапа через временные имена, чтобы не
    перезаписать существующий файл; при сбое выполняется откат;
  * повторный запуск безопасен: уже переименованные пары пропускаются.

Примеры:
    python assets/habr_press/rename_sprites.py --dry-run
    python assets/habr_press/rename_sprites.py --apply
    python assets/habr_press/rename_sprites.py --dir path/to/sprites \
        --map path/to/rename_map.json --apply
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_MAP = HERE / "rename_map.json"
DEFAULT_DIR = HERE / "sprites"

SPRITE_RE = re.compile(r"^sprite[_-]?(\d+)\.png$", re.IGNORECASE)
TMP_PREFIX = ".__habr_rename_"


class MapError(Exception):
    """Ошибка чтения или проверки карты/файлов."""


@dataclass
class PlanItem:
    key: str
    source: Path | None
    source_note: str
    target: Path
    action: str  # rename | already | same | error
    error: str = ""


def _no_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise MapError(f"дублирующийся ключ в JSON: {key!r}")
        result[key] = value
    return result


def load_map(path: Path) -> dict[str, str]:
    if not path.is_file():
        raise MapError(f"не найден файл карты: {path}")
    try:
        raw = json.loads(
            path.read_text(encoding="utf-8"),
            object_pairs_hook=_no_duplicate_keys,
        )
    except MapError:
        raise
    except (OSError, json.JSONDecodeError) as exc:
        raise MapError(f"не удалось прочитать {path}: {exc}") from exc
    if not isinstance(raw, dict) or not raw:
        raise MapError("rename_map.json должен быть непустым JSON-объектом {исходник: цель}")
    for src, dst in raw.items():
        if not isinstance(src, str) or not isinstance(dst, str):
            raise MapError(f"нестроковая запись в карте: {src!r} -> {dst!r}")
        if not src.strip() or not dst.strip():
            raise MapError(f"пустое имя в карте: {src!r} -> {dst!r}")
    return raw  # type: ignore[return-value]


def is_safe_basename(name: str) -> bool:
    """Только имя файла в текущей папке, без путей и спец-имён."""
    if not name or name in {".", ".."}:
        return False
    if "/" in name or "\\" in name or "\x00" in name:
        return False
    if name != Path(name).name:
        return False
    if name.startswith(TMP_PREFIX):
        return False
    return True


def build_sprite_index(
    files: list[Path],
) -> tuple[dict[str, Path], dict[int, list[Path]]]:
    """Точное имя -> файл и номер спрайта -> файлы папки с таким номером."""
    by_name = {p.name: p for p in files}
    by_number: dict[int, list[Path]] = {}
    for entry in files:
        match = SPRITE_RE.match(entry.name)
        if match:
            by_number.setdefault(int(match.group(1)), []).append(entry)
    return by_name, by_number


def resolve_source(
    directory: Path,
    key: str,
    by_name: dict[str, Path],
    by_number: dict[int, list[Path]],
) -> tuple[Path | None, str, str]:
    """Вернуть (файл, пометка, ошибка). Сначала точное имя, потом номер."""
    if not is_safe_basename(key):
        return None, "", "недопустимое имя исходника"
    direct = directory / key
    if direct.is_dir():
        return None, "", "исходник является папкой"
    exact = by_name.get(key)
    if exact is not None:
        return exact, "", ""
    match = SPRITE_RE.match(key)
    if not match:
        return None, "", "файл не найден"
    number = int(match.group(1))
    candidates = by_number.get(number, [])
    if len(candidates) == 1:
        return candidates[0], f"по номеру: {candidates[0].name}", ""
    if len(candidates) > 1:
        names = ", ".join(p.name for p in candidates)
        return None, "", f"неоднозначный номер {number}: {names}"
    return None, "", "файл не найден"


def build_plan(
    mapping: dict[str, str],
    directory: Path,
) -> tuple[list[PlanItem], list[str]]:
    errors: list[str] = []
    files = sorted(
        (p for p in directory.iterdir() if p.is_file()),
        key=lambda p: p.name,
    )
    by_name, by_number = build_sprite_index(files)
    items_by_key: dict[str, PlanItem] = {}

    # 1. Проверяем цели: безопасное имя, .png, без дублей (в т.ч. по регистру).
    valid_targets: dict[str, str] = {}
    targets_cf: dict[str, str] = {}
    for key, target in mapping.items():
        if not is_safe_basename(target):
            err = f"недопустимое имя цели {target!r} (нужно имя файла без путей)"
            errors.append(f"{key}: {err}")
            items_by_key[key] = PlanItem(key, None, "", directory / "_", "error", err)
            continue
        if not target.casefold().endswith(".png"):
            err = f"цель {target!r} должна оканчиваться на .png"
            errors.append(f"{key}: {err}")
            items_by_key[key] = PlanItem(key, None, "", directory / target, "error", err)
            continue
        cf = target.casefold()
        if cf in targets_cf:
            err = f"цель {target!r} совпадает с целью для {targets_cf[cf]!r} (без учёта регистра)"
            errors.append(f"{key}: {err}")
            items_by_key[key] = PlanItem(key, None, "", directory / target, "error", err)
            continue
        targets_cf[cf] = key
        valid_targets[key] = target

    # 2. Сопоставляем исходники и проверяем состояние на диске.
    resolved_sources: dict[str, Path] = {}
    source_owner: dict[Path, str] = {}
    for key, target in valid_targets.items():
        target_path = directory / target
        source, note, err = resolve_source(directory, key, by_name, by_number)
        if err:
            # Исходника нет, но цель уже есть — вероятно, прошлый запуск прошёл.
            if err == "файл не найден" and target_path.is_file():
                items_by_key[key] = PlanItem(
                    key, None, f"уже есть: {target_path.name}", target_path, "already"
                )
            else:
                errors.append(f"{key}: {err}")
                items_by_key[key] = PlanItem(key, None, note, target_path, "error", err)
            continue
        assert source is not None
        if source in source_owner:
            err = f"тот же файл {source.name}, что и у {source_owner[source]!r}"
            errors.append(f"{key}: {err}")
            items_by_key[key] = PlanItem(key, source, note, target_path, "error", err)
            continue
        source_owner[source] = key
        resolved_sources[key] = source
        if source.name == target_path.name:
            items_by_key[key] = PlanItem(key, source, note, target_path, "same")
        elif target_path.exists():
            err = f"цель уже существует: {target_path.name}"
            errors.append(f"{key}: {err}")
            items_by_key[key] = PlanItem(key, source, note, target_path, "error", err)
        else:
            items_by_key[key] = PlanItem(key, source, note, target_path, "rename")

    items = [items_by_key[key] for key in mapping]

    # 3. Предупреждаем о PNG в папке, не упомянутых в карте (не трогаем их).
    accounted = set(resolved_sources.values()) | {
        directory / target for target in valid_targets.values()
    }
    for entry in files:
        if entry.name.startswith("."):
            continue
        if entry.suffix.lower() != ".png" or entry in accounted:
            continue
        print(f"[warn] файл не входит в карту и останется как есть: {entry.name}")

    return items, errors


def apply_renames(items: list[PlanItem], directory: Path) -> int:
    actions = [(item.source, item.target) for item in items if item.action == "rename"]
    if not actions:
        return 0

    pid = os.getpid()
    staged: list[list[object]] = []  # [tmp, src, dst, done]
    try:
        # Этап 1: исходники -> временные имена (защита от перезаписи).
        for i, (src, dst) in enumerate(actions):
            assert src is not None and dst is not None
            if dst.exists():
                raise MapError(f"цель внезапно занята: {dst.name}")
            tmp = directory / f"{TMP_PREFIX}{pid}_{i}_{src.name}"
            if tmp.exists():
                raise MapError(f"временный файл уже существует: {tmp.name}")
            os.rename(src, tmp)
            staged.append([tmp, src, dst, False])

        # Этап 2: временные имена -> целевые.
        for record in staged:
            tmp, src, dst = record[0], record[1], record[2]
            assert isinstance(tmp, Path) and isinstance(src, Path) and isinstance(dst, Path)
            if dst.exists():
                raise MapError(f"цель внезапно занята: {dst.name}")
            os.rename(tmp, dst)
            record[3] = True
    except Exception as exc:  # noqa: BLE001
        rollback_errors: list[str] = []
        for tmp, src, dst, done in reversed(staged):
            assert isinstance(tmp, Path) and isinstance(src, Path) and isinstance(dst, Path)
            try:
                if done:
                    if dst.exists() and not src.exists():
                        os.rename(dst, src)
                elif tmp.exists() and not src.exists():
                    os.rename(tmp, src)
            except OSError as rb_exc:  # noqa: BLE001
                rollback_errors.append(f"{src.name}: {rb_exc}")
        msg = f"ошибка переименования, выполнен откат: {exc}"
        if rollback_errors:
            msg += "; не удалось откатить: " + "; ".join(rollback_errors)
        raise MapError(msg) from exc
    return len(actions)


def print_plan(items: list[PlanItem], errors: list[str], directory: Path, apply: bool) -> None:
    mode = "ПРИМЕНЕНИЕ (--apply)" if apply else "DRY-RUN (изменения не вносятся)"
    print(f"Папка: {directory}")
    print(f"Режим: {mode}")
    print()
    for item in items:
        src_name = item.source.name if item.source is not None else "—"
        note = f" [{item.source_note}]" if item.source_note else ""
        if item.action == "rename":
            tail = "переименовать"
        elif item.action == "already":
            tail = "пропуск: уже переименован"
        elif item.action == "same":
            tail = "без изменений"
        else:
            tail = f"ОШИБКА: {item.error}"
        print(f"  {item.key:<14} ({src_name}){note} -> {item.target.name:<20} {tail}")
    rename_n = sum(1 for i in items if i.action == "rename")
    already_n = sum(1 for i in items if i.action == "already")
    same_n = sum(1 for i in items if i.action == "same")
    error_n = sum(1 for i in items if i.action == "error")
    print()
    print(
        f"Итого: переименовать {rename_n}, уже переименовано {already_n}, "
        f"без изменений {same_n}, ошибок {error_n}"
    )
    if errors:
        print()
        print("Ошибки:")
        for err in errors:
            print(f"  - {err}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Безопасное переименование спрайтов по rename_map.json (по умолчанию dry-run)",
    )
    parser.add_argument(
        "--map", type=Path, default=DEFAULT_MAP,
        help=f"путь к rename_map.json (по умолчанию {DEFAULT_MAP})",
    )
    parser.add_argument(
        "--dir", type=Path, default=DEFAULT_DIR,
        help=f"папка со спрайтами (по умолчанию {DEFAULT_DIR})",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="только напечатать план (режим по умолчанию)")
    mode.add_argument("--apply", action="store_true", help="выполнить переименование")
    args = parser.parse_args(argv)

    apply = bool(args.apply)
    directory = args.dir.expanduser()
    map_path = args.map.expanduser()

    try:
        if not directory.is_dir():
            raise MapError(f"нет папки со спрайтами: {directory}")
        mapping = load_map(map_path)
        items, errors = build_plan(mapping, directory)
        print_plan(items, errors, directory, apply)
        if errors or any(i.action == "error" for i in items):
            print("\nЕсть ошибки — ничего не изменено.", file=sys.stderr)
            return 1
        if not apply:
            if any(i.action == "rename" for i in items):
                print("\nЭто был dry-run. Для переименования запустите с флагом --apply.")
            else:
                print("\nИзменений нет.")
            return 0
        renamed = apply_renames(items, directory)
    except MapError as exc:
        print(f"Ошибка: {exc}", file=sys.stderr)
        return 1
    if renamed:
        print(f"Готово: переименовано файлов — {renamed}.")
    else:
        print("Изменений нет.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
