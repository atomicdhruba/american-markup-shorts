"""Generate branded 1080x1920 YouTube Shorts thumbnails using Pillow."""

from __future__ import annotations

import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# Accent color to gradient pairs for visual variety
_GRADIENT_MAP: dict[str, tuple[str, str]] = {
    "#38BDF8": ("#0C4A6E", "#0369A1"),
    "#22C55E": ("#14532D", "#15803D"),
    "#F59E0B": ("#78350F", "#B45309"),
    "#A855F7": ("#3B0764", "#7E22CE"),
    "#F43F5E": ("#881337", "#BE123C"),
}
_DEFAULT_GRADIENT = ("#1E293B", "#0F172A")


def _hex_to_rgba(color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    clean = color.lstrip("#")
    if len(clean) != 6:
        return (248, 250, 252, alpha)
    return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16), alpha)


def _draw_gradient(draw: ImageDraw.ImageDraw, width: int, height: int, top: str, bottom: str) -> None:
    """Draw a vertical linear gradient background."""
    r1, g1, b1, _ = _hex_to_rgba(top)
    r2, g2, b2, _ = _hex_to_rgba(bottom)
    for y in range(height):
        ratio = y / max(1, height - 1)
        r = int(r1 + (r2 - r1) * ratio)
        g = int(g1 + (g2 - g1) * ratio)
        b = int(b1 + (b2 - b1) * ratio)
        draw.line([(0, y), (width, y)], fill=(r, g, b, 255))


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load a bold sans-serif font; fall back safely to Pillow default."""
    font_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for path in font_candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def generate_thumbnail(
    *,
    title: str,
    accent_color: str,
    output_path: Path,
    kicker: str = "AMERICAN MARKUP",
    landscape: bool = False,
) -> Path:
    """Create a branded editorial thumbnail JPEG (1080x1920 Shorts or 1280x720 16:9 Deep Dive)."""
    width, height = (1280, 720) if landscape else (1080, 1920)
    img = Image.new("RGBA", (width, height))
    draw = ImageDraw.Draw(img, "RGBA")

    top_col, bottom_col = _GRADIENT_MAP.get(accent_color.upper(), _DEFAULT_GRADIENT)
    _draw_gradient(draw, width, height, top_col, bottom_col)

    grid_step = 64 if landscape else 72
    grid_rgba = (255, 255, 255, 18)
    for gx in range(0, width, grid_step):
        draw.line([(gx, 0), (gx, height)], fill=grid_rgba, width=1)
    for gy in range(0, height, grid_step):
        draw.line([(0, gy), (width, gy)], fill=grid_rgba, width=1)

    accent_rgba = _hex_to_rgba(accent_color)
    draw.rectangle([(0, 0), (width, 10 if landscape else 12)], fill=accent_rgba)

    series_font = _load_font(22 if landscape else 30)
    series_txt = "AMERICAN MARKUP  •  DEEP DIVE" if landscape else "AMERICAN MARKUP"
    sb = draw.textbbox((0, 0), series_txt, font=series_font)
    sw = sb[2] - sb[0]
    badge_y = 38 if landscape else 120
    badge_h = 46 if landscape else 62
    draw.rounded_rectangle(
        [(width - sw) // 2 - 24, badge_y, (width + sw) // 2 + 24, badge_y + badge_h],
        radius=24,
        fill=(6, 9, 19, 190),
        outline=_hex_to_rgba(accent_color, 180),
        width=2,
    )
    draw.text(((width - sw) // 2, badge_y + (10 if landscape else 14)), series_txt, font=series_font, fill=(248, 250, 252, 255))

    title_font = _load_font(62 if landscape else 84)
    wrapped = textwrap.fill(title.strip(), width=26 if landscape else 15) or title.strip()
    lines = wrapped.split("\n")[: (3 if landscape else 5)]
    line_height = 76 if landscape else 106
    total_text_height = line_height * len(lines)
    start_y = (
        max(220, (height - total_text_height) // 2 + 30)
        if landscape
        else max(560, (height - total_text_height) // 2 + 40)
    )

    card_top = max(118, start_y - 104) if landscape else max(310, start_y - 190)
    card_bottom = min(height - 96, start_y + total_text_height + 44) if landscape else min(height - 250, start_y + total_text_height + 90)
    draw.rounded_rectangle(
        [64, card_top, width - 64, card_bottom],
        radius=28 if landscape else 36,
        fill=(6, 9, 19, 185),
        outline=_hex_to_rgba(accent_color, 150),
        width=3,
    )

    kicker_font = _load_font(28 if landscape else 40)
    kicker_clean = kicker.strip().upper()[:28] or "THE MARKUP"
    kicker_bbox = draw.textbbox((0, 0), kicker_clean, font=kicker_font)
    kw = kicker_bbox[2] - kicker_bbox[0]
    kh = kicker_bbox[3] - kicker_bbox[1]
    kicker_x = (width - kw) // 2
    kicker_y = max(card_top + 24, start_y - kh - 46) if landscape else max(card_top + 46, start_y - kh - 84)
    pad = 20 if landscape else 26
    draw.rounded_rectangle(
        [kicker_x - pad, kicker_y - 10, kicker_x + kw + pad, kicker_y + kh + 10],
        radius=16,
        fill=accent_rgba,
    )
    draw.text((kicker_x, kicker_y - 3), kicker_clean, font=kicker_font, fill=(6, 9, 19, 255))

    for i, line in enumerate(lines):
        line_bbox = draw.textbbox((0, 0), line, font=title_font)
        lw = line_bbox[2] - line_bbox[0]
        lx = (width - lw) // 2
        ly = start_y + i * line_height
        draw.text((lx + 4, ly + 4), line, font=title_font, fill=(2, 6, 23, 180))
        draw.text((lx, ly), line, font=title_font, fill=(248, 250, 252, 255))

    bar_y = height - (74 if landscape else 190)
    draw.rectangle([(64, bar_y), (width - 64, bar_y + 4)], fill=_hex_to_rgba(accent_color, 160))
    brand_font = _load_font(24 if landscape else 34)
    draw.text((64, bar_y + 16), "US BUSINESS  •  HIDDEN FEES  •  FINTECH", font=brand_font, fill=(226, 232, 240, 255))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(str(output_path), "JPEG", quality=92)
    return output_path
