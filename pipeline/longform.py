"""3-5 minute horizontal 16:9 Deep Dive investigative script generator + Critic QA."""

from __future__ import annotations

import json
import re
from typing import Any, Callable, Optional

from google import genai
from pydantic import BaseModel, ValidationError

from .discovery import enrich_topic_context, format_topic_brief
from .models import CriticVerdict, LongFormBlueprint, RenderedSceneProps, TopicCandidate
from .script_generator import (
    _BACKUP_CLIENTS_CTX,
    _NVIDIA_KEYS_CTX,
    _NVIDIA_MODEL_CTX,
    SCENE_FIELD_SPECS,
    STALE_OPENER_PATTERNS,
    GeminiCriticDTO,
    GeminiSceneDTO,
    HookCandidatePayload,
    StoryLoopPlanDTO,
    _apply_nvidia_cross_critic,
    _assign_scene_visual_diversity,
    _build_rotating_gemini_clients,
    _clip_ui_text,
    _dto_scene_to_dict,
    _format_validation_feedback,
    _generate_structured,
    _generate_winning_hook,
    _pick_weighted_guidance,
    _resolve_zackd_fields,
    _strip_dashes,
    apply_packaging_upgrades,
    pick_preferred_hook_style,
    select_best_topic,
    shared_scene_quality_issues,
)


class LongFormChapterDTO(BaseModel):
    chapter_title: str
    scenes: list[GeminiSceneDTO]


class LongFormBlueprintDTO(BaseModel):
    story_loop: Optional[StoryLoopPlanDTO] = None
    hook_style: str
    sub_niche: str
    accent_color: str
    title: str
    description: str
    tags: list[str]
    pinned_comment: str
    thumbnail_stat: str | None = None
    thumbnail_hook: str | None = None
    visual_mode: str | None = None
    visual_rig: str | None = None
    environment_id: str | None = None
    cutaway_style: str | None = None
    lighting_mood: str | None = None
    character_outfit_hex: str | None = None
    xray_focus: str | None = None
    chapters: list[LongFormChapterDTO]


def build_youtube_chapters_block(scenes: list[RenderedSceneProps], fps: int = 30) -> str:
    """Build valid YouTube description timestamp chapters (starting at 00:00, >=10s apart)."""
    markers: list[tuple[int, str]] = []
    last_title = ""
    last_sec = -100
    rate = max(1, int(fps))

    for sc in scenes:
        title = (sc.chapterTitle or "").strip()
        if not title or title == last_title:
            continue
        sec = int(round(sc.startFrame / float(rate)))
        if not markers:
            sec = 0
        elif sec - last_sec < 10:
            continue
        markers.append((sec, title))
        last_title = title
        last_sec = sec

    if len(markers) < 3:
        return ""
    lines = ["Chapters:"]
    for sec, label in markers:
        mm, ss = divmod(sec, 60)
        lines.append(f"{mm:02d}:{ss:02d} {label}")
    return "\n".join(lines)


def _dto_to_longform_blueprint(dto: LongFormBlueprintDTO, *, topic_slug: str = "") -> LongFormBlueprint:
    chapters: list[dict[str, Any]] = []
    for ch in dto.chapters[:6]:
        scenes = [_dto_scene_to_dict(sc) for sc in ch.scenes]
        chapters.append(
            {
                "chapter_title": _clip_ui_text(_strip_dashes(ch.chapter_title), 48),
                "scenes": scenes[:4],
            }
        )
    clean_title = _clip_ui_text(_strip_dashes(dto.title), 85)
    visual = _resolve_zackd_fields(
        dto.visual_mode,
        dto.visual_rig,
        dto.xray_focus,
        raw_env=dto.environment_id,
        raw_cutaway=dto.cutaway_style,
        raw_lighting_mood=dto.lighting_mood,
        raw_outfit_hex=dto.character_outfit_hex,
        title=clean_title,
        topic_slug=topic_slug,
        sub_niche=dto.sub_niche.strip(),
        hook_style=dto.hook_style.strip(),
    )
    flat_scenes = [sc for ch in chapters for sc in ch["scenes"]]
    _assign_scene_visual_diversity(
        flat_scenes,
        primary_rig=visual["visual_rig"],
        primary_env=visual["environment_id"],
        primary_cutaway=visual["cutaway_style"],
        title=clean_title,
        topic_slug=topic_slug,
        sub_niche=dto.sub_niche.strip(),
        primary_lighting_mood=visual["lighting_mood"],
        outfit_hex=visual["character_outfit_hex"],
    )
    return LongFormBlueprint.model_validate(
        {
            "hook_style": dto.hook_style.strip(),
            "sub_niche": dto.sub_niche.strip(),
            "accent_color": dto.accent_color.strip(),
            "title": clean_title,
            "description": _clip_ui_text(dto.description, 4480),
            "tags": [t.strip() for t in dto.tags if t.strip()][:15],
            "pinned_comment": _clip_ui_text(dto.pinned_comment, 240),
            "thumbnail_stat": _strip_dashes(dto.thumbnail_stat or "")[:18],
            "thumbnail_hook": _strip_dashes(dto.thumbnail_hook or "")[:36],
            "visual_mode": visual["visual_mode"],
            "visual_rig": visual["visual_rig"],
            "environment_id": visual["environment_id"],
            "cutaway_style": visual["cutaway_style"],
            "lighting_mood": visual["lighting_mood"],
            "character_outfit_hex": visual["character_outfit_hex"],
            "xray_focus": visual["xray_focus"],
            "synthetic_media_disclosure": False,
            "chapters": chapters,
        }
    )


def _token_overlap(a: str, b: str) -> float:
    ta = set(re.findall(r"[a-z0-9]{3,}", (a or "").lower()))
    tb = set(re.findall(r"[a-z0-9]{3,}", (b or "").lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / float(len(ta | tb))


def _deterministic_longform_check(bp: LongFormBlueprint) -> list[str]:
    all_scenes = bp.scenes
    full_text = " ".join(s.narration for s in all_scenes) + " " + bp.title
    issues = shared_scene_quality_issues(all_scenes, full_text=full_text)
    opener = all_scenes[0].narration
    if len(opener.split()) > 22:
        issues.append("Chapter 1 opening hook exceeds 22 words; keep cold open tight and urgent")
    for pattern in STALE_OPENER_PATTERNS:
        if re.search(pattern, opener, flags=re.IGNORECASE):
            issues.append("Cold open uses stale filler phrase; open immediately on consumer stakes")
            break
    if len(set(s.scene_type for s in all_scenes)) < 5:
        issues.append("Need at least 5 distinct visual templates across chapters for long-form retention")
    if _token_overlap(opener, all_scenes[-1].narration) >= 0.72:
        issues.append(
            "Final closing scene repeats Scene 0 almost word-for-word; deliver a clear new consumer takeaway instead."
        )
    return issues


def _generate_longform_draft(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    feedback: list[str] | None = None,
    preferred_hook_style: str | None = None,
    winning_hook: HookCandidatePayload | None = None,
) -> LongFormBlueprint:
    feedback_block = ""
    if feedback:
        feedback_block = (
            "\n\nPREVIOUS DEEP-DIVE DRAFT FAILED QA. FIX THESE EXACT ISSUES:\n- "
            + "\n- ".join(feedback)
        )

    winning_hook_block = ""
    if winning_hook is not None:
        winning_hook_block = (
            "\nWINNING 3-ANGLE PACKAGING & COLD OPEN (lock `title`, `hook_style`, `thumbnail_stat`, `thumbnail_hook`, and Chapter 1 Scene 0 `hook_split` cleanly to this winner):\n"
            f"- hook_style: {winning_hook.hook_style}\n"
            f"- title: {winning_hook.title}\n"
            f"- thumbnail_stat: {winning_hook.thumbnail_stat or ''}\n"
            f"- thumbnail_hook: {winning_hook.thumbnail_hook or ''}\n"
            f"- Scene 0 cold open narration: {winning_hook.narration}\n"
            f"- Scene 0 hook_split: kicker={winning_hook.kicker!r}, headline={winning_hook.headline!r}, "
            f"left=({winning_hook.left_label!r}: {winning_hook.left_value!r}), "
            f"right=({winning_hook.right_label!r}: {winning_hook.right_value!r})\n"
        )

    prompt = f"""You are the lead writer and documentary director for "American Markup", crafting a 3-to-4 minute widescreen (16:9) investigative video on US consumer pricing mechanics and corporate business math (think Johnny Harris / Modern MBA / How Money Works pacing).

SOURCE BRIEF (strictly grounded — pull real dollar figures, percentages, dates, and company names from below; NEVER invent stats or fake quotes):
{format_topic_brief(topic)}
{winning_hook_block}
STRATEGY WEIGHTS:
{_pick_weighted_guidance(weights)}
Preferred hook style: {preferred_hook_style or "shock_metric"}

SPOKEN DOCUMENTARY VOICE & CASCADING STORY LOOP PLAYBOOK (CRITICAL):
1. INTERNAL `story_loop` PLAN (fill `story_loop` FIRST in JSON; NEVER output bracket tags like `[HEAD FAKE]` or `[STAKES]` in spoken `narration`):
   - `consumer_stakes`: Real American household/buyer cost, timing, and risk (NO invented melodrama).
   - `big_question`: The macro unresolved paradox holding attention across Chapters 1-3 (DO NOT answer it prematurely in Chapter 1!).
   - `expected_path_a`: What consumers naturally assume happens.
   - `actual_twist_b`: The earned, source-backed reversal revealed via data (`A -> B` Head Fake).
   - `callback_detail`: Concrete dollar figure, fee, or timeline detail planted in Chapter 1 and paid off in Chapter 4.
2. SOUND HUMAN, NEVER LIKE AN ESSAY: Write ONE continuous second-person / character-driven story ("You walk into...", "Your friend...", "Every morning you pay...", "Wait, how did $1 vanish?") with escalating struggle, visual proof, and an unforgettable twist climax. NEVER write dry academic bullet summaries ("Sending two dollars ten to bank. Seventy percent pays two percent.")! Use spoken American English, natural contractions ("you're", "doesn't", "won't", "here's"), short active sentences (8-18 words), and second-person wallet stakes ("Next time you spend $100 at Target...").
   STRICTLY FORBIDDEN PHRASES & LEAKY TRANSITIONS: "Examining a simple...", "demonstrates how", "command astonishing", "negligible additional cost", "scales seamlessly", "frequently observe", "in today's economy", "furthermore", "delve into", "Moving on to...", "Another factor is...", "So anyway, the next...".
3. CO-DESIGNED PACKAGING (NO 3X PARAPHRASE): Title sets the intrigue, `thumbnail_hook` poses the visual mystery, and Scene 0 immediately drops viewers into the conflict in <=20 words WITHOUT repeating `title` verbatim.
4. CASCADING CHAPTER LOOPS, PER-SCENE 3D CUTAWAY SETS + PROOF CARDS & ZERO-DEAD-AIR RE-HOOKS (4 chapters, `chapter_title` 4-36 chars each, ZERO em-dashes or en-dashes anywhere on-screen, in `chapter_title`, or in captions):
   - DUAL-LAYER SYNC: Write crisp spoken documentary voiceover matched to **per-scene 3D cutaway exhibit sets + upper American Markup proof cards**. Every spoken dollar/percent/count MUST match the upper card stats digit-for-digit ("$1.6 billion" spoken = "$1.6B" on screen).
   - Keep narration calm, confident, deadpan cause-and-effect: `"what happens when..."` physical action -> hidden internal cross-section cutaway (`sfx="xray_scan"` on the mechanism reveal) -> real economic result -> clean callback payoff. Use comma-bridged spoken continuity across 1.5-2.5s visual cuts (ending a clause on a comma "," when bridging into the next cut) so audio never stalls while the 3D rig swaps!
   - PER-SCENE 3D METADATA: Set `scene_type`, `visual_rig`, `custom_3d_scene` (when `visual_rig="custom_diorama"`), `environment_id`, `cutaway_style`, `lighting_mood`, `camera_framing`, `transition_in`, `show_character`, `character_mood`, `character_prop`, `story_shot_mode`, `actor_pose`, `counterparty_role`, `pov_action`, `world_popups`, `prop_title`, `prop_metric`, `prop_sublabel`, `prop_variant`, `prop_items`, and close-up foley `sfx` on EVERY scene. Rotate `story_shot_mode` cleanly following the Zack D character spine (`full_world_action` -> `over_shoulder_counter` -> `xray_mechanism_cutaway` -> `pov_hands_closeup` -> `overhead_map_sweep` -> `climax_reveal_push`), NEVER repeating `pov_hands_closeup` back-to-back, with `show_character=true` on `full_world_action`/`over_shoulder_counter`/`climax_reveal_push`, `show_character=false` on `pov_hands_closeup`, topic-authentic `counterparty_role`, grounded `pov_action`, and 2-3 dash-free numeric `world_popups`! **PREFER bespoke `visual_rig="custom_diorama"` + `custom_3d_scene` assemblies tailored to this documentary's exact real-world objects** (e.g. Starbucks: `coffee_cup_cutaway`+`smartphone_slate`; Ozempic/pharma: `pharma_autoinjector_pen`+`pharma_vial_tray`+`prescription_bottle`; Nvidia/data centers: `gpu_heatsink_module`+`water_cooling_tower`; gas/oil: `fuel_pump_unit`+`oil_barrel_drum`; streaming/TV: `curved_tv_monitor`; tickets/concerts: `ticket_kiosk_gate`; student debt: `graduation_cap_scroll`; solar/EV: `solar_panel_array`/`ev_battery_pack`; sneakers: `sneaker_display_box`; groceries/soda: `grocery_carton_pack`/`aluminum_soda_can`), optionally pairing 1-2 specialist rigs when directly native (`tax_match_vault`, `housing_deed_model`, `utility_grid_meter`, `vehicle_dealer_lift`, `filing_ledger_press`, `medical_billing_desk`, `airline_cabin_seat`, `stock_ticker_tower`, `shipping_container`, `drive_thru_kiosk`, `ai_chip_server`, `card_terminal`, `subscription_vault`, `shrink_package`, `receipt_printer`, `money_flow_scale`). Keep hero parts (`parts[0].part`), `layout`, `surface_finish`, and `backdrop_style` fresh across scenes (never repeating consecutive values!), NEVER repeat any non-custom specialist `visual_rig` within 4 scenes (cooldown >= 4), NEVER place `shrink_package` in non-grocery stories, change `environment_id`, `lighting_mood`, and `cutaway_style` across consecutive middle scenes, and NEVER spam `"hard_match"` transitions (use kinetic `"dolly_through"`, `"whip_left"`, `"crane_tilt"`, `"whip_right"`, `"iris_reveal"`, `"light_leak_warm"`). Ground every `prop_title`/`prop_metric`/`prop_sublabel`/`prop_items` row and every `custom_3d_scene.parts[*].label`/`value` in THIS scene's real numbers (zero placeholder literals or em/en-dashes). Match `environment_id` across all 12 sets (keeping Scene 0 & final closer matched for replay loop), and match close-up foley `sfx` (`hook_hit`, `xray_scan`, `card_tap`, `printer_zip`, `coin_clink`, `vault_latch`, `stamp`, `whoosh`, `pop`, `tick`, `cash`, `riser_snap`).
   - Chapter 1 ("Stakes & Macro Big Question"): 3 scenes opening with `hook_split` (<=240 chars) landing real consumer stakes + planting `callback_detail` WITHOUT giving away the answer yet. End with an urgent unresolved question jumping directly into Chapter 2.
   - Chapter 2 ("Assumption A vs. Twist B"): 3-4 scenes contrasting what buyers assume (`expected_path_a`) before dissolving into the earned dollar split/receipt breakdown (`actual_twist_b` via `receipt_breakdown`, `dollar_split`, `flow_diagram`, using `sfx="xray_scan"` on the reveal). End immediately with a sharp escalation Re-Hook (e.g., "If stores hate losing that cut, why don't they just refuse it?").
   - Chapter 3 ("Escalated Micro-Loop & Moat"): 3-4 scenes revealing margins, moats, and leverage (`bar_chart`, `comparison_table`, `timeline_stack`). End on a curiosity bridge straight into Chapter 4.
   - Chapter 4 ("Callback Payoff & Takeaway"): 3 scenes ending with `loop_closer` (<=240 chars) resolving `callback_detail` cleanly and delivering a fresh consumer insight (never repeating Scene 0 verbatim).
5. EXHIBIT WALKTHROUGH & REAL QUOTES: On data visuals (`receipt_breakdown`, `dollar_split`, `bar_chart`, `stat_counter`), explicitly walk viewers through at least 1-2 numbers visible on screen rather than summarizing vaguely. Only use `quote_highlight` for a real named person, company filing, or agency from the brief—NEVER write `"Leading financial analysts"` or `"Experts say"`.
6. SCENES & TIMING (3-TO-4 MINUTE DOCUMENTARY — NOT A SHORT):
   - Total 12 to 15 scenes across 4 chapters (`3-4` scenes per chapter). NEVER repeat adjacent `scene_type`; use >=5 distinct visual templates.
   - CRITICAL WORD BUDGET: Total spoken words MUST be 340 to 540 words (under 280 words fails validation automatically). Write 13-20 words on `hook_split`, 18-28 words on `loop_closer`, and 26-38 spoken words (~170-260 chars, two tight punchy sentences walking through exact numbers) on EVERY middle scene. NEVER use Shorts pacing (6 to 8 snappy scenes of 8 to 15 words / 55..155 words total) for a Deep Dive!
   - Rotate distinct `scene_type`s across beats and keep a vivid physical `broll_query` populated cleanly on EVERY scene for compatibility (avoid "phone", "app", "screen", or "analytics").
   - Character caps per `narration`: <= 250 chars on `hook_split`/`loop_closer`, <= 380 chars on middle scenes.
- `story_loop`: object with `consumer_stakes`, `big_question`, `expected_path_a`, `actual_twist_b`, `callback_detail` (internal plan only)
- `hook_style`: one of "shock_metric", "contrarian_myth", "hidden_mechanism", "costly_mistake".
- `sub_niche`: one of "us_business_money", "consumer_economics", "fintech_and_cards", "ai_business_models", "big_tech_money".
- `visual_mode`: `"clay_cartoon"` or `"macro_object"`.
- `visual_rig`: PREFER `"custom_diorama"` paired with `custom_3d_scene` (unique per-scene objects from the 28-part catalog tailored to THIS topic!), or optionally pair directly native specialist rigs from the 16 archetypes: `"card_terminal"`, `"receipt_printer"`, `"shrink_package"`, `"subscription_vault"`, `"money_flow_scale"`, `"ai_chip_server"`, `"stock_ticker_tower"`, `"airline_cabin_seat"`, `"medical_billing_desk"`, `"drive_thru_kiosk"`, `"shipping_container"`, `"filing_ledger_press"`, `"tax_match_vault"`, `"housing_deed_model"`, `"utility_grid_meter"`, `"vehicle_dealer_lift"`.
- `environment_id`: grounded US set matching the topic, one of `"retail_checkout"`, `"grocery_aisle"`, `"bank_vault_desk"`, `"datacenter_aisle"`, `"subscription_office"`, `"warehouse_scale_bay"`, `"trading_floor_wall"`, `"airport_gate_desk"`, `"clinic_pharmacy_counter"`, `"port_customs_dock"`, `"treasury_audit_room"`, `"suburban_street_plot"`.
- `lighting_mood`: `"warm_retail"`, `"cold_tech"`, `"noir_vault"`, `"clinical_white"`, `"market_neon"`, `"daylight_terminal"`, or `"amber_industrial"`.
- `character_outfit_hex`: curated hex color like `"#2B6CB0"`, `"#B45309"`, `"#0F766E"`, `"#6D28D9"`, `"#BE123C"`, or `"#334155"`.
- `cutaway_style`: `"cross_section"`, `"exploded"`, or `"xray_shell"` (rotate across scenes).
- `xray_focus`: concise 3 to 6 word internal mechanism label <=48 chars with NO em-dashes or en-dashes (e.g. `"per-swipe toll, zero loans"`).
- `accent_color`: hex like "#38BDF8", "#22C55E", "#F59E0B", "#A855F7", or "#F43F5E".
- `title`: crisp 28-72 chars US Deep Dive curiosity title (front-load entity + stakes in first 45 chars; avoid `#shorts`, quotes, or flat news ticker phrasing).
- `description`: 100-420 chars clean 1-2 sentence investigation summary (NO `#shorts`, NO inline `#hashtags` or `Source:` duplicates).
- `tags`: 8-12 keyword phrases mixing exact entity names + conversational US search queries; `pinned_comment`: sharp 2-choice debate question <= 140 chars.
- `thumbnail_stat`: 1 massive poster metric <= 8 chars (e.g. "$14T", "68%", "$0.00") grounded in the script.
- `thumbnail_hook`: 2-4 high-CTR uppercase curiosity words <= 24 chars that NEVER repeat the full title (e.g. "NEVER LENDS $1", "PURE TOLLBOOTH", "HIDDEN 3% CUT").

{SCENE_FIELD_SPECS}{feedback_block}"""

    dto = _generate_structured(client, model, prompt, LongFormBlueprintDTO, temperature=0.55)
    return _dto_to_longform_blueprint(dto, topic_slug=topic.slug)


def _review_longform_draft(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    bp: LongFormBlueprint,
    nvidia_keys: list[str],
    nvidia_model: str,
) -> CriticVerdict:
    issues = _deterministic_longform_check(bp)
    if issues:
        return CriticVerdict(
            approved=False,
            factual_score=5,
            retention_score=5,
            policy_safe=False,
            reasons=issues,
        )

    prompt = (
        "Audit this 3-5 minute widescreen US Business explainer for factual grounding, "
        "conversational voice, chapter transitions, YPP compliance, and exact spoken-to-visual numeric consistency.\n\n"
        f"Source Brief:\n{format_topic_brief(topic)}\n\n"
        f"Draft JSON:\n{json.dumps(bp.model_dump(), indent=2)[:12000]}\n\n"
        "Reject (`approved=false`) if:\n"
        "- Narration sounds like stiff academic essay prose instead of engaging conversational documentary storytelling.\n"
        "- Chapter 1 gives away the final payoff prematurely, or middle chapters feel like linear facts with no `expected_path_a -> actual_twist_b` Head Fake contrast.\n"
        "- Chapters use leaky dead-air transitions ('Moving on to', 'Another point is'), Scene 0 paraphrases `title` verbatim, or Scene N repeats Scene 0.\n"
        "- `quote_highlight` invents vague attributions like 'Financial Analysts' or numbers mismatch between visuals and speech."
    )
    dto = _generate_structured(client, model, prompt, GeminiCriticDTO, temperature=0.1)
    verdict = CriticVerdict(
        approved=dto.approved,
        factual_score=max(1, min(10, dto.factual_score)),
        retention_score=max(1, min(10, dto.retention_score)),
        policy_safe=dto.policy_safe,
        reasons=dto.reasons,
    )
    if not verdict.policy_safe or verdict.factual_score < 7 or verdict.retention_score < 7:
        verdict.approved = False
        return verdict
    return _apply_nvidia_cross_critic(
        topic=topic,
        blueprint=bp,  # type: ignore[arg-type]
        verdict=verdict,
        nvidia_keys=nvidia_keys,
        nvidia_model=nvidia_model,
    )


def create_verified_longform_blueprint(
    *,
    api_key: str,
    model: str,
    candidates: list[TopicCandidate],
    weights: dict[str, dict[str, float]],
    max_attempts: int = 3,
    max_topic_fallbacks: int = 3,
    on_topic_rejected: Callable[[TopicCandidate, list[str]], None] | None = None,
    seed_key: str = "",
    api_keys: list[str] | None = None,
    nvidia_api_keys: list[str] | None = None,
    nvidia_model: str = "qwen/qwen4-35b-a3b",
) -> tuple[TopicCandidate, LongFormBlueprint, CriticVerdict]:
    """Generate and verify a 3-5 min multi-chapter 16:9 Deep Dive script."""
    clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key, timeout_ms=30_000)
    client, backup_clients = clients[0], clients[1:]

    ctx_token = _BACKUP_CLIENTS_CTX.set(backup_clients)
    nim_keys_token = _NVIDIA_KEYS_CTX.set(nvidia_api_keys or [])
    nim_model_token = _NVIDIA_MODEL_CTX.set(nvidia_model)
    try:
        primary = select_best_topic(client, model, candidates)
        ordered = [primary] + [c for c in candidates if c.slug != primary.slug]
        topic_pool = ordered[: max(1, max_topic_fallbacks)]
        target_hook = pick_preferred_hook_style(weights, seed_key or primary.slug)

        last_topic = primary
        last_bp: LongFormBlueprint | None = None
        last_verdict: CriticVerdict | None = None
        last_error: Exception | None = None

        for idx, raw_topic in enumerate(topic_pool):
            topic = enrich_topic_context(raw_topic)
            winning_hook = _generate_winning_hook(
                client=client,
                backup_clients=backup_clients,
                gemini_model=model,
                nvidia_keys=nvidia_api_keys or [],
                nvidia_model=nvidia_model,
                topic=topic,
                mode="longform",
            )
            feedback: list[str] | None = None
            topic_verdict: CriticVerdict | None = None
            topic_error: Exception | None = None
            for _ in range(max_attempts):
                try:
                    bp = _generate_longform_draft(
                        client,
                        model,
                        topic,
                        weights,
                        feedback=feedback,
                        preferred_hook_style=target_hook,
                        winning_hook=winning_hook,
                    )
                except (ValidationError, ValueError) as exc:
                    topic_error = exc
                    last_error = exc
                    feedback = [
                        f"Schema/structure validation failed: {_format_validation_feedback(exc, is_longform=True)}"
                    ]
                    continue

                verdict = _review_longform_draft(
                    client,
                    model,
                    topic,
                    bp,
                    nvidia_api_keys or [],
                    nvidia_model,
                )
                last_topic = topic
                last_bp = bp
                last_verdict = verdict
                topic_verdict = verdict
                if verdict.approved:
                    bp = apply_packaging_upgrades(bp, topic, is_longform=True)
                    return topic, bp, verdict
                feedback = verdict.reasons or ["Tighten narrative flow and factual precision."]

            reasons = (topic_verdict.reasons if topic_verdict else None) or (
                [_format_validation_feedback(topic_error, is_longform=True)] if topic_error else ["QA rejected"]
            )
            # Only record content/policy rejections; do not blacklist valid evergreen topics on internal schema/API retries.
            if on_topic_rejected is not None and topic_verdict is not None:
                on_topic_rejected(topic, reasons)
            if idx + 1 < len(topic_pool):
                print(f"[longform] Topic '{topic.slug}' rejected; retrying '{topic_pool[idx + 1].slug}'...")

        if last_bp is not None and last_verdict is not None:
            return last_topic, last_bp, last_verdict
        assert last_error is not None
        raise last_error
    finally:
        _BACKUP_CLIENTS_CTX.reset(ctx_token)
        _NVIDIA_KEYS_CTX.reset(nim_keys_token)
        _NVIDIA_MODEL_CTX.reset(nim_model_token)
