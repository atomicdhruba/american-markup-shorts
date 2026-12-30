import React from "react";
import { BarChartScene } from "./scenes/BarChartScene";
import { CalloutCardScene } from "./scenes/CalloutCardScene";
import { ComparisonTableScene } from "./scenes/ComparisonTableScene";
import { DollarSplitScene } from "./scenes/DollarSplitScene";
import { DocumentZoomScene } from "./scenes/DocumentZoomScene";
import { DotGridScene } from "./scenes/DotGridScene";
import { FlowDiagramScene } from "./scenes/FlowDiagramScene";
import { HookSplitScene } from "./scenes/HookSplitScene";
import { LineChartScene } from "./scenes/LineChartScene";
import { LoopCloserScene } from "./scenes/LoopCloserScene";
import { QuoteHighlightScene } from "./scenes/QuoteHighlightScene";
import { ReceiptBreakdownScene } from "./scenes/ReceiptBreakdownScene";
import { StatCounterScene } from "./scenes/StatCounterScene";
import { TimelineStackScene } from "./scenes/TimelineStackScene";
import type { RenderedScene } from "./schema";
import type { VisualTheme } from "./themes";

export const SceneBody: React.FC<{
  readonly scene: RenderedScene;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
}> = ({ scene, accentColor, theme }) => {
  switch (scene.scene_type) {
    case "hook_split":
      return <HookSplitScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "stat_counter":
      return <StatCounterScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "bar_chart":
      return <BarChartScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "flow_diagram":
      return <FlowDiagramScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "callout_card":
      return <CalloutCardScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "loop_closer":
      return <LoopCloserScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "comparison_table":
      return <ComparisonTableScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "timeline_stack":
      return <TimelineStackScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "quote_highlight":
      return <QuoteHighlightScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "receipt_breakdown":
      return (
        <ReceiptBreakdownScene
          data={scene.data}
          accentColor={accentColor}
          theme={theme}
          propSublabel={scene.propSublabel}
          calloutMetric={scene.calloutMetric}
        />
      );
    case "dollar_split":
      return <DollarSplitScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "dot_grid":
      return <DotGridScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "line_chart":
      return <LineChartScene data={scene.data} accentColor={accentColor} theme={theme} />;
    case "document_zoom":
      return <DocumentZoomScene data={scene.data} accentColor={accentColor} theme={theme} />;
    default:
      return null;
  }
};

function isSpeechActiveAtFrame(
  scenes: readonly RenderedScene[],
  fps: number,
  globalFrame: number
): boolean {
  const scene = scenes.find(
    (s) => globalFrame >= s.startFrame && globalFrame < s.startFrame + s.durationInFrames
  );
  if (!scene || !scene.captions.length) {
    return false;
  }
  const localMs = ((globalFrame - scene.startFrame) / Math.max(1, fps)) * 1000;
  return scene.captions.some(
    (c) => localMs >= c.startMs - 80 && localMs <= c.endMs + 110
  );
}

export function computeMusicVolume(
  scenes: readonly RenderedScene[],
  fps: number,
  globalFrame: number
): number {
  let speechScore = 0;
  for (let offset = -2; offset <= 2; offset++) {
    if (isSpeechActiveAtFrame(scenes, fps, globalFrame + offset)) {
      speechScore += 1;
    }
  }
  const ratio = speechScore / 5;
  return 0.21 - ratio * 0.11;
}

export function getBeatSfxFrames(
  scene: RenderedScene
): Array<{ frame: number; file: string; vol: number }> {
  const events: Array<{ frame: number; file: string; vol: number }> = [];
  const d = scene.data;
  if (scene.scene_type === "hook_split") {
    const variant = String(d.hook_variant ?? "spotlight_stat");
    const slamFile =
      scene.visualRig === "card_terminal" || scene.visualRig === "drive_thru_kiosk"
        ? "sfx/card_tap.wav"
        : scene.visualRig === "stock_ticker_tower" || variant === "price_shock"
          ? "sfx/coin_clink.wav"
          : "sfx/stamp.wav";
    if (scene.durationInFrames > 18) {
      events.push({ frame: 10, file: slamFile, vol: 0.3 });
    }
    const riserFrame = Math.max(16, scene.durationInFrames - 7);
    if (scene.durationInFrames > riserFrame + 1) {
      events.push({ frame: riserFrame, file: "sfx/riser_snap.wav", vol: 0.24 });
    }
  } else if (scene.scene_type === "receipt_breakdown") {
    const items = Array.isArray(d.items) ? d.items : [];
    const leadFoley =
      scene.visualRig === "receipt_printer" ||
      scene.visualRig === "medical_billing_desk" ||
      scene.visualRig === "filing_ledger_press"
        ? "sfx/printer_zip.wav"
        : "sfx/tick.wav";
    if (scene.durationInFrames > 12) {
      events.push({ frame: 5, file: leadFoley, vol: 0.24 });
    }
    items.forEach((_, idx) => {
      if (idx > 0) {
        events.push({ frame: 6 + idx * 6, file: "sfx/tick.wav", vol: 0.16 });
      }
    });
    const stampFrame = Math.max(14, Math.min(26, Math.floor(scene.durationInFrames * 0.48)));
    if (scene.durationInFrames > stampFrame + 3) {
      events.push({ frame: stampFrame, file: "sfx/stamp.wav", vol: 0.32 });
    }
  } else if (scene.scene_type === "bar_chart") {
    const bars = Array.isArray(d.bars) ? d.bars : [];
    bars.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: idx * 4, file: "sfx/tick.wav", vol: 0.16 });
    });
    if (
      (scene.visualRig === "money_flow_scale" ||
        scene.visualRig === "stock_ticker_tower" ||
        scene.visualRig === "airline_cabin_seat" ||
        scene.visualRig === "shipping_container") &&
      scene.durationInFrames > 28
    ) {
      events.push({ frame: 20, file: "sfx/coin_clink.wav", vol: 0.24 });
    }
  } else if (scene.scene_type === "flow_diagram") {
    const steps = Array.isArray(d.steps) ? d.steps : [];
    steps.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: idx * 8, file: "sfx/tick.wav", vol: 0.16 });
    });
    if (scene.visualRig === "subscription_vault" && scene.durationInFrames > 22) {
      events.push({ frame: 14, file: "sfx/vault_latch.wav", vol: 0.26 });
    } else if (scene.visualRig === "drive_thru_kiosk" && scene.durationInFrames > 22) {
      events.push({ frame: 14, file: "sfx/card_tap.wav", vol: 0.24 });
    } else if (scene.visualRig === "filing_ledger_press" && scene.durationInFrames > 22) {
      events.push({ frame: 14, file: "sfx/stamp.wav", vol: 0.26 });
    }
  } else if (scene.scene_type === "timeline_stack") {
    const evs = Array.isArray(d.events) ? d.events : [];
    evs.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: 2 + idx * 5, file: "sfx/tick.wav", vol: 0.16 });
    });
  } else if (scene.scene_type === "dollar_split") {
    if (scene.durationInFrames > 42) {
      events.push({
        frame: 30,
        file:
          scene.visualRig === "money_flow_scale" ||
          scene.visualRig === "stock_ticker_tower" ||
          scene.visualRig === "shipping_container"
            ? "sfx/coin_clink.wav"
            : "sfx/cash.wav",
        vol: 0.28,
      });
    }
  } else if (scene.scene_type === "stat_counter") {
    if (scene.durationInFrames > 30) {
      events.push({
        frame: 22,
        file:
          scene.visualRig === "subscription_vault"
            ? "sfx/vault_latch.wav"
            : scene.visualRig === "stock_ticker_tower"
              ? "sfx/coin_clink.wav"
              : scene.visualRig === "medical_billing_desk"
                ? "sfx/printer_zip.wav"
                : "sfx/pop.wav",
        vol: 0.24,
      });
    }
  } else if (scene.scene_type === "line_chart") {
    if (scene.durationInFrames > 26) {
      events.push({
        frame: 22,
        file: scene.visualRig === "stock_ticker_tower" ? "sfx/coin_clink.wav" : "sfx/pop.wav",
        vol: 0.2,
      });
    }
  } else if (scene.scene_type === "document_zoom") {
    if (scene.durationInFrames > 24 && d.stamp_text) {
      events.push({
        frame: 18,
        file:
          scene.visualRig === "receipt_printer" || scene.visualRig === "medical_billing_desk"
            ? "sfx/printer_zip.wav"
            : "sfx/stamp.wav",
        vol: 0.28,
      });
    }
  } else if (scene.scene_type === "comparison_table") {
    if (scene.durationInFrames > 20) {
      events.push({ frame: 8, file: "sfx/tick.wav", vol: 0.16 });
    }
    if (scene.durationInFrames > 28 && scene.visualRig === "airline_cabin_seat") {
      events.push({ frame: 20, file: "sfx/stamp.wav", vol: 0.24 });
    }
  } else if (scene.scene_type === "dot_grid") {
    if (scene.visualRig === "subscription_vault" && scene.durationInFrames > 20) {
      events.push({ frame: 12, file: "sfx/vault_latch.wav", vol: 0.24 });
    }
  }
  return events.filter((e) => e.frame > 0 && e.frame < scene.durationInFrames - 1);
}
