"""High-CTR YouTube thumbnail generator (Remotion Chromium Still + rich Pillow fallback)."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageStat

_BG_PALETTE: dict[str, tuple[str, str]] = {
    "#38BDF8": ("#050B18", "#0A2540"),
    "#22C55E": ("#04120B", "#0B3B22"),
    "#F59E0B": ("#140C04", "#3B2106"),
    "#A855F7": ("#10051F", "#2D0E54"),
    "#F43F5E": ("#16050B", "#450B1E"),
}
_DEFAULT_BG = ("#050811", "#111A2E")

_STAT_RE = re.compile(
    r"(\$[\d,.]+(?:\s?(?:Trillion|Billion|Million|trillion|billion|million|[TBMK]\b))?|\d+(?:\.\d+)?%|\d+[xX]\b|\d+\s?ms\b)"
)
_CONTRAST_SPLIT_RE = re.compile(
    r"\b(?:but|yet|without|while)\b", flags=re.IGNORECASE
)
_LEADING_FILLER_RE = re.compile(
    r"^(?:why|how|the reason|here'?s why|what happens when)\s+", flags=re.IGNORECASE
)


def _hex_to_rgba(color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    clean = color.lstrip("#")
    if len(clean) != 6:
        return (56, 189, 248, alpha)
    return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16), alpha)


def _compact_stat(raw: str) -> str:
    txt = re.sub(r"\s+", " ", (raw or "").strip())
    txt = re.sub(r"\s+trillion\b", "T", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\s+billion\b", "B", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\s+million\b", "M", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\s+thousand\b", "K", txt, flags=re.IGNORECASE)
    return txt[:12]


def _get_field(obj: Any, key: str, default: Any = "") -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _scene_data(scene: Any) -> dict[str, Any]:
    if scene is None:
        return {}
    if isinstance(scene, dict):
        data = scene.get("data")
        return data if isinstance(data, dict) else scene
    data = getattr(scene, "data", None)
    if isinstance(data, dict):
        return data
    if hasattr(scene, "model_dump"):
        return scene.model_dump()
    return {}


def _split_two_lines(phrase: str, max_line_len: int = 14) -> tuple[str, str]:
    words = [w for w in re.sub(r"\s+", " ", phrase.strip()).split(" ") if w]
    if not words:
        return ("THE HIDDEN", "PRICE TRAP")
    if len(words) == 1:
        return (words[0].upper()[:max_line_len], "")

    best_idx = 1
    best_diff = 999
    for i in range(1, len(words)):
        l1 = " ".join(words[:i])
        l2 = " ".join(words[i:])
        diff = abs(len(l1) - len(l2))
        if max(len(l1), len(l2)) <= max_line_len and diff < best_diff:
            best_diff = diff
            best_idx = i

    if best_diff == 999:
        best_idx = max(1, len(words) // 2)

    line1 = " ".join(words[:best_idx]).upper()
    line2 = " ".join(words[best_idx:]).upper()
    if len(line1) > max_line_len + 2 and best_idx > 1:
        line1 = " ".join(words[: best_idx - 1]).upper()
        line2 = " ".join(words[best_idx - 1 :]).upper()
    return (line1[:18], line2[:18])


def extract_thumbnail_story(
    *,
    title: str,
    kicker: str = "AMERICAN MARKUP",
    blueprint: Any | None = None,
    props: Any | None = None,
    hero_stat: str | None = None,
    hook_words: str | None = None,
    left_label: str | None = None,
    left_value: str | None = None,
    right_label: str | None = None,
    right_value: str | None = None,
) -> dict[str, str]:
    """Derive punchy non-repetitive poster copy, mega stat, and contrast proof values."""
    bp_scenes = list(_get_field(blueprint, "scenes", []) or [])
    prop_scenes = list(_get_field(props, "scenes", []) or [])
    first_data = _scene_data(bp_scenes[0] if bp_scenes else (prop_scenes[0] if prop_scenes else None))

    clean_kicker = (
        (kicker or "").strip()
        or str(first_data.get("kicker") or "").strip()
        or "THE REAL COST"
    )
    if clean_kicker.upper() in {"AMERICAN MARKUP", "DEEP DIVE"}:
        clean_kicker = str(first_data.get("kicker") or "INSIDE THE MATH").strip()

    l_label = (left_label or str(first_data.get("left_label") or "")).strip()
    l_val = (left_value or str(first_data.get("left_value") or "")).strip()
    r_label = (right_label or str(first_data.get("right_label") or "")).strip()
    r_val = (right_value or str(first_data.get("right_value") or "")).strip()

    chosen_stat = (hero_stat or _get_field(blueprint, "thumbnail_stat", "") or "").strip()
    raw_stat_match = ""
    if not chosen_stat:
        if l_val and any(ch.isdigit() for ch in l_val):
            is_zero_left = bool(re.match(r"^\$?0+(?:\.0+)?%?$", l_val.strip()))
            if is_zero_left and r_val and any(ch.isdigit() for ch in r_val):
                chosen_stat = r_val
            else:
                chosen_stat = l_val
        elif r_val and any(ch.isdigit() for ch in r_val):
            chosen_stat = r_val

    if not chosen_stat:
        for sc in bp_scenes or prop_scenes:
            st = _get_field(sc, "scene_type", "")
            d = _scene_data(sc)
            if st == "stat_counter" and d.get("target_number") is not None:
                num = float(d["target_number"])
                dec = int(d.get("decimals", 0) or 0)
                val_str = f"{num:.{dec}f}" if dec > 0 else f"{int(round(num))}"
                chosen_stat = f"{d.get('number_prefix', '')}{val_str}{d.get('number_suffix', '')}".strip()
                break
            if st == "dot_grid" and d.get("stat_headline"):
                chosen_stat = str(d["stat_headline"]).strip()
                break
            if st == "receipt_breakdown" and d.get("total_value"):
                chosen_stat = str(d["total_value"]).strip()
                break

    if not chosen_stat:
        m = _STAT_RE.search(title or "")
        if m:
            raw_stat_match = m.group(1)
            chosen_stat = raw_stat_match

    compact_hero = _compact_stat(chosen_stat)

    explicit_hook = (hook_words or _get_field(blueprint, "thumbnail_hook", "") or "").strip()
    if explicit_hook:
        line1, line2 = _split_two_lines(explicit_hook)
    else:
        clean_title = re.sub(r"\s+", " ", (title or "").strip().strip('"'))
        contrast_parts = _CONTRAST_SPLIT_RE.split(clean_title, maxsplit=1)
        if len(contrast_parts) == 2 and len(contrast_parts[1].strip().split()) >= 2:
            tail_words = contrast_parts[1].strip().split()[:4]
            line1, line2 = _split_two_lines(" ".join(tail_words))
        else:
            stripped = _LEADING_FILLER_RE.sub("", clean_title)
            for token in (raw_stat_match, chosen_stat, compact_hero):
                if token:
                    stripped = stripped.replace(token, " ")
            stripped = re.sub(r"\s+", " ", stripped).strip(" -:,.")
            words = stripped.split()
            if len(words) > 4:
                words = [
                    w
                    for w in words
                    if w.lower()
                    not in {
                        "its",
                        "their",
                        "your",
                        "that",
                        "this",
                        "every",
                        "the",
                        "a",
                        "an",
                        "of",
                        "to",
                        "for",
                        "combo",
                    }
                ]
            take = 5 if len(" ".join(words[:5])) <= 28 else 4
            line1, line2 = _split_two_lines(" ".join(words[:take]) or clean_title)

    return {
        "badge": clean_kicker.upper()[:28],
        "heroStat": compact_hero,
        "hookLine1": line1,
        "hookLine2": line2,
        "leftLabel": l_label[:22],
        "leftValue": l_val[:18],
        "rightLabel": r_label[:22],
        "rightValue": r_val[:18],
    }


def _score_image_visual_quality(image_path: Path) -> float:
    """Prefer well-exposed, high-contrast, crisp subject frames over dark/blurry fades."""
    try:
        with Image.open(image_path) as im:
            gray = im.convert("L").resize((320, 180))
            st = ImageStat.Stat(gray)
            mean_luma = st.mean[0]
            contrast = st.stddev[0]
            sharpness = ImageStat.Stat(gray.filter(ImageFilter.FIND_EDGES)).stddev[0]
            if mean_luma < 32 or mean_luma > 228:
                return (contrast + sharpness * 0.4) * 0.2
            brightness_bonus = 1.0 - abs(mean_luma - 122.0) / 135.0
            return (contrast + sharpness * 0.45) * max(0.35, brightness_bonus)
    except Exception:
        return -1.0


def _extract_best_broll_frame(*, props: Any | None, public_dir: Path) -> str:
    """Sample frames across scene B-roll and save the sharpest frame to public/thumb_bg.jpg."""
    scenes = list(_get_field(props, "scenes", []) or [])
    candidates: list[tuple[Path, str]] = []
    for sc in scenes[:4]:
        for key in ("mediaFile", "mediaFileAlt"):
            rel = str(_get_field(sc, key, "") or "").strip()
            kind = str(
                _get_field(
                    sc,
                    "mediaType" if key == "mediaFile" else "mediaTypeAlt",
                    "none",
                )
                or ""
            )
            if rel and kind in {"video", "image"}:
                p = public_dir / rel
                if p.exists():
                    candidates.append((p, kind))

    if not candidates:
        return ""

    ffmpeg_bin = shutil.which("ffmpeg")
    best_path: Path | None = None
    best_score = -1.0
    temp_files: list[Path] = []
    dest_bg = public_dir / "thumb_bg.jpg"

    for idx, (src_path, kind) in enumerate(candidates[:4]):
        if kind == "image":
            score = _score_image_visual_quality(src_path)
            if score > best_score:
                best_score = score
                best_path = src_path
            continue

        if not ffmpeg_bin:
            continue
        for t_idx, ts in enumerate(("0.9", "2.1")):
            probe = public_dir / f"_thumb_probe_{idx}_{t_idx}.jpg"
            temp_files.append(probe)
            cmd = [
                ffmpeg_bin,
                "-y",
                "-ss",
                ts,
                "-i",
                str(src_path),
                "-vframes",
                "1",
                "-q:v",
                "2",
                str(probe),
            ]
            res = subprocess.run(
                cmd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
            if res.returncode == 0 and probe.exists():
                score = _score_image_visual_quality(probe)
                if score > best_score:
                    best_score = score
                    best_path = probe

    try:
        if best_path and best_path.exists():
            with Image.open(best_path) as im:
                im.convert("RGB").save(str(dest_bg), "JPEG", quality=92)
            return "thumb_bg.jpg"
    finally:
        for tmp in temp_files:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
    return ""


def _render_remotion_still_thumbnail(
    *,
    remotion_dir: Path,
    output_path: Path,
    thumb_props: dict[str, Any],
) -> bool:
    npx_bin = shutil.which("npx")
    if not npx_bin or not remotion_dir.exists():
        return False

    public_dir = remotion_dir / "public"
    public_dir.mkdir(parents=True, exist_ok=True)
    thumb_props_path = public_dir / "thumb_props.json"
    thumb_props_path.write_text(json.dumps(thumb_props, indent=2), encoding="utf-8")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        npx_bin,
        "remotion",
        "still",
        "ThumbnailCard",
        str(output_path.resolve()),
        f"--props={thumb_props_path.resolve()}",
        "--image-format=jpeg",
        "--jpeg-quality=92",
    ]
    print(f"[thumbnail] Rendering high-CTR poster via Remotion: {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=str(remotion_dir), check=False)
    return proc.returncode == 0 and output_path.exists() and output_path.stat().st_size > 10_000


def _draw_gradient(draw: ImageDraw.ImageDraw, width: int, height: int, top: str, bottom: str) -> None:
    r1, g1, b1, _ = _hex_to_rgba(top)
    r2, g2, b2, _ = _hex_to_rgba(bottom)
    for y in range(height):
        ratio = y / max(1, height - 1)
        r = int(r1 + (r2 - r1) * ratio)
        g = int(g1 + (g2 - g1) * ratio)
        b = int(b1 + (b2 - b1) * ratio)
        draw.line([(0, y), (width, y)], fill=(r, g, b, 255))


def _load_font(size: int, *, impact: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    impact_candidates = [
        "C:/Windows/Fonts/impact.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    regular_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for path in impact_candidates if impact else regular_candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _render_pillow_fallback(
    *,
    thumb_props: dict[str, Any],
    accent_color: str,
    output_path: Path,
    bg_path: Path | None = None,
) -> Path:
    """High-contrast offline fallback using Pillow when Remotion Chromium is unavailable."""
    width = int(thumb_props["width"])
    height = int(thumb_props["height"])
    landscape = width > height
    img = Image.new("RGBA", (width, height))
    draw = ImageDraw.Draw(img, "RGBA")

    top_col, bottom_col = _BG_PALETTE.get(accent_color.upper(), _DEFAULT_BG)
    _draw_gradient(draw, width, height, top_col, bottom_col)

    if bg_path and bg_path.exists():
        try:
            with Image.open(bg_path) as raw_bg:
                bg = raw_bg.convert("RGB")
                target_w = int(width * 0.72) if landscape else width
                scale = max(target_w / bg.width, height / bg.height)
                resized = bg.resize((int(bg.width * scale), int(bg.height * scale)), Image.Resampling.LANCZOS)
                left = max(0, (resized.width - target_w) // 2)
                top = max(0, (resized.height - height) // 2)
                cropped = resized.crop((left, top, left + target_w, top + height)).convert("RGBA")
                img.paste(cropped, (width - target_w if landscape else 0, 0))
                scrim = Image.new("RGBA", (width, height), (0, 0, 0, 0))
                sd = ImageDraw.Draw(scrim, "RGBA")
                for x in range(width):
                    if landscape:
                        t = x / max(1, width - 1)
                        alpha = int(248 if t < 0.38 else max(70, 248 - (t - 0.38) * 320))
                        sd.line([(x, 0), (x, height)], fill=(4, 7, 17, alpha))
                if not landscape:
                    sd.rectangle([(0, 0), (width, height)], fill=(4, 7, 17, 175))
                img = Image.alpha_composite(img, scrim)
                draw = ImageDraw.Draw(img, "RGBA")
        except Exception:
            pass

    dot_step = 28 if landscape else 32
    for gx in range(14, width, dot_step):
        for gy in range(14, height, dot_step):
            draw.point((gx, gy), fill=(255, 255, 255, 28))

    accent_rgba = _hex_to_rgba(accent_color)
    draw.rectangle([(0, 0), (10 if landscape else width, height if landscape else 12)], fill=accent_rgba)

    hero_stat = str(thumb_props.get("heroStat") or "")
    badge = str(thumb_props.get("badge") or "THE REAL COST")
    line1 = str(thumb_props.get("hookLine1") or "")
    line2 = str(thumb_props.get("hookLine2") or "")
    l_label = str(thumb_props.get("leftLabel") or "")
    l_val = str(thumb_props.get("leftValue") or "")
    r_label = str(thumb_props.get("rightLabel") or "")
    r_val = str(thumb_props.get("rightValue") or "")

    badge_font = _load_font(22 if landscape else 30)
    bb = draw.textbbox((0, 0), badge, font=badge_font)
    bw = bb[2] - bb[0]

    if landscape:
        lx = 56
        by = 128
        draw.rounded_rectangle([lx, by, lx + bw + 36, by + 44], radius=8, fill=(225, 29, 72, 255))
        draw.text((lx + 18, by + 8), badge, font=badge_font, fill=(255, 255, 255, 255))

        cy = by + 64
        if hero_stat:
            hfont = _load_font(154 if len(hero_stat) <= 5 else 118, impact=True)
            draw.text((lx + 4, cy + 4), hero_stat, font=hfont, fill=(4, 7, 17, 240))
            draw.text((lx, cy), hero_stat, font=hfont, fill=(250, 204, 21, 255))
            cy += 162

        tfont = _load_font(76, impact=True)
        if line1:
            draw.text((lx + 3, cy + 3), line1, font=tfont, fill=(4, 7, 17, 245))
            draw.text((lx, cy), line1, font=tfont, fill=(255, 255, 255, 255))
            cy += 88
        if line2:
            tb = draw.textbbox((0, 0), line2, font=tfont)
            tw = tb[2] - tb[0]
            draw.rounded_rectangle([lx, cy, lx + tw + 36, cy + 88], radius=10, fill=(255, 255, 255, 255))
            draw.rectangle([lx, cy, lx + 10, cy + 88], fill=accent_rgba)
            draw.text((lx + 20, cy + 6), line2, font=tfont, fill=(4, 7, 17, 255))

        rx = 770
        draw.rounded_rectangle(
            [rx, 138, width - 52, 540],
            radius=22,
            fill=(7, 11, 24, 232),
            outline=_hex_to_rgba(accent_color, 180),
            width=3,
        )
        if l_val and r_val:
            lf = _load_font(18)
            vf = _load_font(54, impact=True)
            draw.text((rx + 28, 172), l_label.upper(), font=lf, fill=(148, 163, 184, 255))
            draw.text((rx + 28, 202), l_val, font=vf, fill=accent_rgba)
            draw.line([(rx + 28, 305), (width - 80, 305)], fill=(255, 59, 48, 220), width=4)
            draw.rounded_rectangle(
                [rx + 24, 338, width - 76, 508],
                radius=14,
                fill=(127, 29, 29, 140),
                outline=(255, 59, 48, 255),
                width=3,
            )
            draw.text((rx + 42, 358), r_label.upper(), font=lf, fill=(254, 205, 211, 255))
            draw.text((rx + 42, 392), r_val, font=_load_font(62, impact=True), fill=(255, 255, 255, 255))
        else:
            bars = [70, 115, 165, 230]
            for bi, bh in enumerate(bars):
                bx = rx + 46 + bi * 86
                by2 = 470
                col = accent_rgba if bi == 2 else ((250, 204, 21, 255) if bi == 3 else (100, 116, 139, 170))
                draw.rounded_rectangle([bx, by2 - bh, bx + 56, by2], radius=8, fill=col)
    else:
        bx = (width - (bw + 44)) // 2
        draw.rounded_rectangle([bx, 290, bx + bw + 44, 352], radius=12, fill=(225, 29, 72, 255))
        draw.text((bx + 22, 304), badge, font=badge_font, fill=(255, 255, 255, 255))

        cy = 430
        if hero_stat:
            hfont = _load_font(196 if len(hero_stat) <= 5 else 148, impact=True)
            hb = draw.textbbox((0, 0), hero_stat, font=hfont)
            hx = (width - (hb[2] - hb[0])) // 2
            draw.text((hx + 5, cy + 5), hero_stat, font=hfont, fill=(4, 7, 17, 240))
            draw.text((hx, cy), hero_stat, font=hfont, fill=(250, 204, 21, 255))
            cy += 235

        tfont = _load_font(92, impact=True)
        for idx, line in enumerate((line1, line2)):
            if not line:
                continue
            tb = draw.textbbox((0, 0), line, font=tfont)
            tw = tb[2] - tb[0]
            tx = (width - tw) // 2
            if idx == 1:
                draw.rounded_rectangle([tx - 24, cy - 6, tx + tw + 24, cy + 106], radius=14, fill=(250, 204, 21, 255))
                draw.text((tx, cy), line, font=tfont, fill=(4, 7, 17, 255))
            else:
                draw.text((tx + 4, cy + 4), line, font=tfont, fill=(4, 7, 17, 245))
                draw.text((tx, cy), line, font=tfont, fill=(255, 255, 255, 255))
            cy += 120

        if l_val and r_val:
            draw.rounded_rectangle(
                [88, 1260, width - 88, 1500],
                radius=24,
                fill=(7, 11, 24, 232),
                outline=_hex_to_rgba(accent_color, 180),
                width=3,
            )
            lf = _load_font(24)
            vf = _load_font(56, impact=True)
            draw.text((130, 1300), l_label.upper(), font=lf, fill=(148, 163, 184, 255))
            draw.text((130, 1345), l_val, font=vf, fill=accent_rgba)
            draw.text((width - 420, 1300), r_label.upper(), font=lf, fill=(254, 205, 211, 255))
            draw.text((width - 420, 1345), r_val, font=vf, fill=(255, 255, 255, 255))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(str(output_path), "JPEG", quality=92)
    return output_path


def _infer_sub_niche(title: str, blueprint: Any | None) -> str:
    explicit = str(_get_field(blueprint, "sub_niche", "") or "").strip()
    if explicit:
        return explicit
    low = (title or "").lower()
    if any(k in low for k in ("visa", "mastercard", "card", "bank", "payment", "credit", "fintech")):
        return "fintech_and_cards"
    return "consumer_economics"


def generate_thumbnail(
    *,
    title: str,
    accent_color: str,
    output_path: Path,
    kicker: str = "AMERICAN MARKUP",
    landscape: bool = False,
    blueprint: Any | None = None,
    props: Any | None = None,
    remotion_dir: Path | None = None,
    hero_stat: str | None = None,
    hook_words: str | None = None,
    left_label: str | None = None,
    left_value: str | None = None,
    right_label: str | None = None,
    right_value: str | None = None,
) -> Path:
    """Create a high-CTR editorial thumbnail JPEG (1080x1920 Shorts or 1280x720 16:9 Deep Dive)."""
    width, height = (1280, 720) if landscape else (1080, 1920)
    story = extract_thumbnail_story(
        title=title,
        kicker=kicker,
        blueprint=blueprint,
        props=props,
        hero_stat=hero_stat,
        hook_words=hook_words,
        left_label=left_label,
        left_value=left_value,
        right_label=right_label,
        right_value=right_value,
    )

    bg_rel = ""
    bg_abs: Path | None = None
    if remotion_dir is not None and props is not None:
        public_dir = remotion_dir / "public"
        bg_rel = _extract_best_broll_frame(props=props, public_dir=public_dir)
        if bg_rel:
            bg_abs = public_dir / bg_rel

    thumb_props: dict[str, Any] = {
        "width": width,
        "height": height,
        "accentColor": accent_color,
        "badge": story["badge"],
        "heroStat": story["heroStat"],
        "hookLine1": story["hookLine1"],
        "hookLine2": story["hookLine2"],
        "leftLabel": story["leftLabel"],
        "leftValue": story["leftValue"],
        "rightLabel": story["rightLabel"],
        "rightValue": story["rightValue"],
        "bgImageFile": bg_rel,
        "seriesTag": "AMERICAN MARKUP",
        "hookStyle": str(_get_field(blueprint, "hook_style", "shock_metric") or "shock_metric"),
        "subNiche": _infer_sub_niche(title, blueprint),
    }

    if remotion_dir is not None and _render_remotion_still_thumbnail(
        remotion_dir=remotion_dir,
        output_path=output_path,
        thumb_props=thumb_props,
    ):
        return output_path

    return _render_pillow_fallback(
        thumb_props=thumb_props,
        accent_color=accent_color,
        output_path=output_path,
        bg_path=bg_abs,
    )
