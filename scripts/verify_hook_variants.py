"""Render Still frames 0 and 15 across all 4 HookSplitScene variants for visual QA."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VARIANTS = ("price_shock", "receipt_zoom", "split_stack", "spotlight_stat")

SAMPLES: dict[str, dict[str, object]] = {
    "price_shock": {
        "kicker": "PRINTING TRAP",
        "headline": "INK COSTS MORE THAN GOLD",
        "left_label": "Printer Tag",
        "left_value": "$79",
        "right_label": "Ink Gallon",
        "right_value": "$3,000",
        "captionWords": ["Never", "trust", "a", "$79", "printer"],
    },
    "receipt_zoom": {
        "kicker": "CHECKOUT FEES",
        "headline": "THE $38 GHOST FEE",
        "left_label": "Ticket Face",
        "left_value": "$100",
        "right_label": "Checkout Bill",
        "right_value": "$138",
        "captionWords": ["You're", "paying", "$38", "extra"],
    },
    "split_stack": {
        "kicker": "CHECKOUT MARKUP",
        "headline": "CASH PAYS MORE",
        "left_label": "You Think",
        "left_value": "$0 Fee",
        "right_label": "Real Cost",
        "right_value": "+3% Markup",
        "captionWords": ["Every", "swipe", "taxes", "cash"],
    },
    "spotlight_stat": {
        "kicker": "COFFEE BANK",
        "headline": "NOT JUST COFFEE",
        "left_label": "Cards Loaded",
        "left_value": "45M",
        "right_label": "Idle App Cash",
        "right_value": "$1.6B",
        "captionWords": ["Your", "coffee", "app", "acts", "like", "bank"],
    },
}


def build_sample_props(variant: str) -> dict[str, object]:
    s = SAMPLES[variant]
    words = list(s["captionWords"])  # type: ignore[arg-type]
    captions = [
        {
            "text": ("" if i == 0 else " ") + w,
            "startMs": i * 320,
            "endMs": (i + 1) * 320,
            "timestampMs": i * 320 + 160,
            "confidence": 0.99,
        }
        for i, w in enumerate(words)
    ]
    return {
        "runId": f"qa-{variant}",
        "fps": 30,
        "width": 1080,
        "height": 1920,
        "totalDurationInFrames": 60,
        "accentColor": "#38BDF8",
        "hookStyle": "shock_metric",
        "seriesBadge": "AMERICAN MARKUP",
        "musicFile": "",
        "scenes": [
            {
                "scene_type": "hook_split",
                "durationInFrames": 60,
                "startFrame": 0,
                "audioFile": "",
                "mediaType": "none",
                "sfx": "hook_hit",
                "captions": captions,
                "data": {
                    "hook_variant": variant,
                    "kicker": s["kicker"],
                    "headline": s["headline"],
                    "left_label": s["left_label"],
                    "left_value": s["left_value"],
                    "right_label": s["right_label"],
                    "right_value": s["right_value"],
                },
            }
        ],
    }


def main() -> int:
    out_dir = ROOT / "out" / "variant_stills"
    out_dir.mkdir(parents=True, exist_ok=True)
    remotion_dir = ROOT / "remotion"
    npx_bin = "npx.CMD" if sys.platform == "win32" else "npx"

    for variant in VARIANTS:
        props_path = out_dir / f"props_{variant}.json"
        props_path.write_text(json.dumps(build_sample_props(variant)), encoding="utf-8")
        for frame in (0, 15):
            dest_png = out_dir / f"{variant}_f{frame}.png"
            cmd = [
                npx_bin,
                "remotion",
                "still",
                "ShortVideo",
                str(dest_png),
                f"--frame={frame}",
                f"--props={props_path}",
            ]
            proc = subprocess.run(cmd, cwd=str(remotion_dir), capture_output=True, text=True, check=False)
            if proc.returncode != 0:
                print(f"[verify] FAILED {variant} frame {frame}: {proc.stderr[-300:]}")
                return 1
            print(f"[verify] Rendered {dest_png.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
