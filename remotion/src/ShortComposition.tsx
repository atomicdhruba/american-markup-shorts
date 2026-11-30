import React from "react";
import { Audio } from "@remotion/media";
import { loadFont } from "@remotion/google-fonts/SpaceGrotesk";
import { AbsoluteFill, Sequence, staticFile } from "remotion";
import { BackgroundGrid } from "./components/BackgroundGrid";
import { ProgressBar } from "./components/ProgressBar";
import { SafeCaptions } from "./components/SafeCaptions";
import { BarChartScene } from "./scenes/BarChartScene";
import { CalloutCardScene } from "./scenes/CalloutCardScene";
import { ComparisonTableScene } from "./scenes/ComparisonTableScene";
import { FlowDiagramScene } from "./scenes/FlowDiagramScene";
import { HookSplitScene } from "./scenes/HookSplitScene";
import { LoopCloserScene } from "./scenes/LoopCloserScene";
import { QuoteHighlightScene } from "./scenes/QuoteHighlightScene";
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
    default:
      return null;
  }
};

export const ShortComposition: React.FC<ShortProps> = (props) => {
  return (
    <AbsoluteFill style={{ fontFamily, backgroundColor: "#060913" }}>
      <BackgroundGrid accentColor={props.accentColor} />

      {props.musicFile ? (
        <Audio src={staticFile(props.musicFile)} loop volume={0.35} />
      ) : null}

      {props.scenes.map((scene, idx) => (
        <Sequence
          key={`${scene.scene_type}-${idx}`}
          name={`${idx + 1}-${scene.scene_type}`}
          from={scene.startFrame}
          durationInFrames={scene.durationInFrames}
        >
          {scene.audioFile ? <Audio src={staticFile(scene.audioFile)} volume={1} /> : null}
          {scene.sfx ? <Audio src={staticFile(`sfx/${scene.sfx}.wav`)} volume={0.45} /> : null}

          <SceneBody scene={scene} accentColor={props.accentColor} />

          <SafeCaptions captions={scene.captions} accentColor={props.accentColor} />
        </Sequence>
      ))}

      <ProgressBar accentColor={props.accentColor} seriesBadge={props.seriesBadge} />
    </AbsoluteFill>
  );
};
