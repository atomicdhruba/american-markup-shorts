import React from "react";
import { Audio } from "@remotion/media";
import { loadFont } from "@remotion/google-fonts/SpaceGrotesk";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { BackgroundGrid } from "./components/BackgroundGrid";
import { ProgressBar } from "./components/ProgressBar";
import { SafeCaptions } from "./components/SafeCaptions";
import { SceneBackdrop } from "./components/SceneBackdrop";
import { BarChartScene } from "./scenes/BarChartScene";
import { CalloutCardScene } from "./scenes/CalloutCardScene";
import { ComparisonTableScene } from "./scenes/ComparisonTableScene";
import { DollarSplitScene } from "./scenes/DollarSplitScene";
import { DotGridScene } from "./scenes/DotGridScene";
import { FlowDiagramScene } from "./scenes/FlowDiagramScene";
import { HookSplitScene } from "./scenes/HookSplitScene";
import { LoopCloserScene } from "./scenes/LoopCloserScene";
import { QuoteHighlightScene } from "./scenes/QuoteHighlightScene";
import { ReceiptBreakdownScene } from "./scenes/ReceiptBreakdownScene";
import { StatCounterScene } from "./scenes/StatCounterScene";
import { TimelineStackScene } from "./scenes/TimelineStackScene";
import type { RenderedScene, ShortProps } from "./schema";

const { fontFamily } = loadFont("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

const SceneBody: React.FC<{
  readonly scene: RenderedScene;
  readonly accentColor: string;
}> = ({ scene, accentColor }) => {
  switch (scene.scene_type) {
    case "hook_split":
      return <HookSplitScene data={scene.data} accentColor={accentColor} />;
    case "stat_counter":
      return <StatCounterScene data={scene.data} accentColor={accentColor} />;
    case "bar_chart":
      return <BarChartScene data={scene.data} accentColor={accentColor} />;
    case "flow_diagram":
      return <FlowDiagramScene data={scene.data} accentColor={accentColor} />;
    case "callout_card":
      return <CalloutCardScene data={scene.data} accentColor={accentColor} />;
    case "loop_closer":
      return <LoopCloserScene data={scene.data} accentColor={accentColor} />;
    case "comparison_table":
      return <ComparisonTableScene data={scene.data} accentColor={accentColor} />;
    case "timeline_stack":
      return <TimelineStackScene data={scene.data} accentColor={accentColor} />;
    case "quote_highlight":
      return <QuoteHighlightScene data={scene.data} accentColor={accentColor} />;
    case "receipt_breakdown":
      return <ReceiptBreakdownScene data={scene.data} accentColor={accentColor} />;
    case "dollar_split":
      return <DollarSplitScene data={scene.data} accentColor={accentColor} />;
    case "dot_grid":
      return <DotGridScene data={scene.data} accentColor={accentColor} />;
    default:
      return null;
  }
};

const SceneStage: React.FC<{
  readonly sceneIndex: number;
  readonly isLast: boolean;
  readonly durationInFrames: number;
  readonly children: React.ReactNode;
}> = ({ sceneIndex, isLast, durationInFrames, children }) => {
  const frame = useCurrentFrame();

  // Keep Frame 0 of Scene 0 100% sharp as a scroll-stopper thumbnail
  const enterProgress =
    sceneIndex === 0
      ? 1
      : interpolate(frame, [0, 7], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });

  const exitProgress =
    !isLast && durationInFrames > 14
      ? interpolate(frame, [durationInFrames - 5, durationInFrames], [1, 0.85], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  const enterTranslateY = sceneIndex % 2 === 1 ? (1 - enterProgress) * 32 : 0;
  const enterTranslateX = sceneIndex > 0 && sceneIndex % 2 === 0 ? (1 - enterProgress) * 38 : 0;
  const scale =
    sceneIndex === 0 ? 1 : interpolate(enterProgress, [0, 1], [1.035, 1]);

  return (
    <AbsoluteFill
      style={{
        opacity: enterProgress * exitProgress,
        transform: `translate(${enterTranslateX}px, ${enterTranslateY}px) scale(${scale})`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

function getBeatSfxFrames(scene: RenderedScene): Array<{ frame: number; file: string; vol: number }> {
  const events: Array<{ frame: number; file: string; vol: number }> = [];
  const d = scene.data;
  if (scene.scene_type === "receipt_breakdown") {
    const items = Array.isArray(d.items) ? d.items : [];
    items.forEach((_, idx) => {
      events.push({ frame: 6 + idx * 8, file: "sfx/tick.wav", vol: 0.16 });
    });
    if (scene.durationInFrames > 40) {
      events.push({ frame: 36, file: "sfx/stamp.wav", vol: 0.34 });
    }
  } else if (scene.scene_type === "bar_chart") {
    const bars = Array.isArray(d.bars) ? d.bars : [];
    bars.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: idx * 6, file: "sfx/tick.wav", vol: 0.16 });
    });
  } else if (scene.scene_type === "flow_diagram") {
    const steps = Array.isArray(d.steps) ? d.steps : [];
    steps.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: idx * 14, file: "sfx/tick.wav", vol: 0.16 });
    });
  } else if (scene.scene_type === "timeline_stack") {
    const evs = Array.isArray(d.events) ? d.events : [];
    evs.forEach((_, idx) => {
      if (idx > 0) events.push({ frame: 4 + idx * 8, file: "sfx/tick.wav", vol: 0.16 });
    });
  } else if (scene.scene_type === "dollar_split") {
    if (scene.durationInFrames > 42) {
      events.push({ frame: 38, file: "sfx/cash.wav", vol: 0.28 });
    }
  } else if (scene.scene_type === "stat_counter") {
    if (scene.durationInFrames > 30) {
      events.push({ frame: 26, file: "sfx/pop.wav", vol: 0.22 });
    }
  }
  return events.filter((e) => e.frame > 0 && e.frame < scene.durationInFrames - 3);
}

export const ShortComposition: React.FC<ShortProps> = (props) => {
  return (
    <AbsoluteFill style={{ fontFamily, backgroundColor: "#060913" }}>
      <BackgroundGrid accentColor={props.accentColor} hookStyle={props.hookStyle} />

      {props.musicFile ? (
        <Audio src={staticFile(props.musicFile)} loop volume={0.14} />
      ) : null}

      {props.scenes.map((scene, idx) => {
        const beatSfx = getBeatSfxFrames(scene);
        const isLast = idx === props.scenes.length - 1;

        return (
          <Sequence
            key={`${scene.scene_type}-${idx}`}
            name={`${idx + 1}-${scene.scene_type}`}
            from={scene.startFrame}
            durationInFrames={scene.durationInFrames}
          >
            {scene.audioFile ? <Audio src={staticFile(scene.audioFile)} volume={1} /> : null}
            {scene.sfx ? (
              <Audio src={staticFile(`sfx/${scene.sfx}.wav`)} volume={0.35} />
            ) : null}

            {beatSfx.map((b, bIdx) => (
              <Sequence key={`beat-${idx}-${bIdx}`} from={b.frame} durationInFrames={18}>
                <Audio src={staticFile(b.file)} volume={b.vol} />
              </Sequence>
            ))}

            <SceneStage
              sceneIndex={idx}
              isLast={isLast}
              durationInFrames={scene.durationInFrames}
            >
              <SceneBackdrop
                mediaFile={scene.mediaFile}
                mediaType={scene.mediaType}
                accentColor={props.accentColor}
                sceneIndex={idx}
                durationInFrames={scene.durationInFrames}
              />
              <SceneBody scene={scene} accentColor={props.accentColor} />
            </SceneStage>

            <SafeCaptions captions={scene.captions} accentColor={props.accentColor} />
          </Sequence>
        );
      })}

      <ProgressBar accentColor={props.accentColor} seriesBadge={props.seriesBadge} />
    </AbsoluteFill>
  );
};
