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
  useVideoConfig,
} from "remotion";
import { BackgroundGrid } from "./components/BackgroundGrid";
import { SafeCaptions } from "./components/SafeCaptions";
import { SceneBackdrop } from "./components/SceneBackdrop";
import { XrayRevealFX } from "./components/XrayRevealFX";
import { computeMusicVolume, getBeatSfxFrames, SceneBody } from "./sceneHelpers";
import type { ShortProps } from "./schema";
import { resolveVisualTheme, type VisualTheme } from "./themes";
import { ZackDStage, type ZackDSceneInput } from "./zackd";

const { fontFamily } = loadFont("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

const WidescreenTopBar: React.FC<{
  readonly accentColor: string;
  readonly seriesBadge: string;
  readonly chapterTitle?: string;
  readonly theme: VisualTheme;
}> = ({ accentColor, seriesBadge, chapterTitle, theme }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const pct = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "absolute",
        top: 34,
        left: 64,
        right: 64,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 18px",
            borderRadius: theme.isLight ? 6 : 999,
            backgroundColor: theme.badgeBg,
            border: `1.5px solid ${theme.badgeBorder}`,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              backgroundColor: theme.accentHot,
            }}
          />
          <span
            style={{
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: theme.badgeText,
            }}
          >
            {seriesBadge}
          </span>
        </div>

        {chapterTitle ? (
          <div
            style={{
              padding: "8px 18px",
              borderRadius: theme.isLight ? 6 : 999,
              backgroundColor: theme.badgeBg,
              border: `1px solid ${theme.badgeBorder}`,
              fontSize: 17,
              fontWeight: 700,
              letterSpacing: "0.05em",
              color: theme.isLight ? "#FFE14D" : theme.accentPrimary,
              textTransform: "uppercase",
            }}
          >
            {chapterTitle}
          </div>
        ) : null}
      </div>

      <div
        style={{
          position: "relative",
          width: "100%",
          height: 5,
          borderRadius: 999,
          backgroundColor: "rgba(148, 163, 184, 0.2)",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: `linear-gradient(90deg, ${accentColor} 0%, #FFE14D 100%)`,
            boxShadow: `0 0 12px ${accentColor}88`,
            borderRadius: 999,
          }}
        />
        {pct > 1 ? (
          <div
            style={{
              position: "absolute",
              left: `${pct}%`,
              top: "50%",
              width: 12,
              height: 12,
              borderRadius: "50%",
              backgroundColor: "#FFFFFF",
              border: `2.5px solid ${accentColor}`,
              boxShadow: `0 0 14px ${accentColor}`,
              transform: "translate(-50%, -50%)",
            }}
          />
        ) : null}
      </div>
    </div>
  );
};

export const DeepDiveComposition: React.FC<ShortProps> = (props) => {
  const frame = useCurrentFrame();
  const isZackD = props.visualStyle !== "legacy_cards";
  const theme = resolveVisualTheme({
    runId: props.runId,
    hookStyle: props.hookStyle,
    visualTheme: props.visualTheme,
    accentColor: props.accentColor,
  });
  const activeFoundIdx = props.scenes.findIndex(
    (s) => frame >= s.startFrame && frame < s.startFrame + s.durationInFrames
  );
  const activeIdx = activeFoundIdx >= 0 ? activeFoundIdx : 0;
  const activeScene = props.scenes[activeIdx] || props.scenes[0];
  const activeIsXray =
    Boolean(activeScene) &&
    (activeScene.cameraBeat === "xray" || activeScene.sfx === "xray_scan");
  const activeLacksBroll =
    Boolean(activeScene) &&
    (!activeScene.mediaFile || activeScene.mediaType === "none");
  const showPersistentZackD =
    isZackD && (activeIdx <= 1 || activeIsXray || activeLacksBroll);

  const stageScenes: ZackDSceneInput[] = React.useMemo(
    () =>
      props.scenes.map((s) => ({
        scene_type: s.scene_type,
        startFrame: s.startFrame,
        durationInFrames: s.durationInFrames,
        sfx: s.sfx,
        cameraBeat: s.cameraBeat ?? undefined,
        calloutMetric: s.calloutMetric,
        visualMode: s.visualMode ?? undefined,
        visualRig: s.visualRig ?? undefined,
        environmentId: s.environmentId ?? undefined,
        cutawayStyle: s.cutawayStyle ?? undefined,
        custom3dScene: s.custom3dScene ?? undefined,
        propTitle: s.propTitle ?? undefined,
        propMetric: s.propMetric ?? undefined,
        propSublabel: s.propSublabel ?? undefined,
        propVariant: s.propVariant ?? undefined,
        propItems: s.propItems ?? undefined,
        lightingMood: s.lightingMood ?? undefined,
        cameraFraming: s.cameraFraming ?? undefined,
        showCharacter: s.showCharacter ?? undefined,
        characterMood: s.characterMood ?? undefined,
        characterProp: s.characterProp ?? undefined,
        characterOutfitHex: s.characterOutfitHex ?? undefined,
        transitionIn: s.transitionIn ?? undefined,
        shotBeats: s.shotBeats,
        captions: s.captions,
        data: s.data,
      })),
    [props.scenes]
  );

  return (
    <AbsoluteFill style={{ fontFamily, backgroundColor: theme.bgBase }}>
      <BackgroundGrid
        accentColor={theme.accentPrimary}
        hookStyle={props.hookStyle}
        theme={theme}
      />

      {props.musicFile ? (
        <Audio
          src={staticFile(props.musicFile)}
          loop
          loopVolumeCurveBehavior="extend"
          volume={(f) => computeMusicVolume(props.scenes, props.fps, f)}
        />
      ) : null}

      {/* Persistent WebGL Zack D 3D stage in the left EXHIBIT monitor (avoids remounts across hero/X-ray beats) */}
      {showPersistentZackD ? (
        <div
          style={{
            position: "absolute",
            left: 68,
            top: 168,
            width: 820,
            height: 462,
            borderRadius: 18,
            overflow: "hidden",
            border: theme.cardBorder,
            boxShadow: theme.cardShadow,
            backgroundColor: "#060913",
          }}
        >
          <ZackDStage
            width={820}
            height={462}
            frame={frame}
            fps={props.fps}
            totalDurationInFrames={props.totalDurationInFrames}
            runId={props.runId}
            hookStyle={props.hookStyle}
            accentColor={theme.accentPrimary}
            visualMode={props.visualMode ?? undefined}
            visualRig={props.visualRig ?? undefined}
            environmentId={props.environmentId ?? undefined}
            cutawayStyle={props.cutawayStyle ?? undefined}
            lightingMood={props.lightingMood ?? undefined}
            characterOutfitHex={props.characterOutfitHex ?? undefined}
            xrayFocus={props.xrayFocus}
            scenes={stageScenes}
            showVignette={false}
          />
        </div>
      ) : null}

      {props.scenes.map((scene, idx) => {
        const beatSfx = getBeatSfxFrames(scene);
        const enter =
          idx === 0
            ? 1
            : interpolate(frame - scene.startFrame, [0, 9], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.16, 1, 0.3, 1),
              });
        const cardSlide = idx === 0 ? 0 : (1 - enter) * 22;
        const isXray = scene.cameraBeat === "xray" || scene.sfx === "xray_scan";
        const lackingBroll = !scene.mediaFile || scene.mediaType === "none";
        const useSceneZackD = isZackD && (idx <= 1 || isXray || lackingBroll);

        return (
          <Sequence
            key={`${scene.scene_type}-${idx}`}
            name={`dd-${idx + 1}-${scene.scene_type}`}
            from={scene.startFrame}
            durationInFrames={scene.durationInFrames}
          >
            {scene.audioFile ? <Audio src={staticFile(scene.audioFile)} volume={1} /> : null}
            {scene.sfx ? (
              <Audio src={staticFile(`sfx/${scene.sfx}.wav`)} volume={0.32} />
            ) : null}
            {beatSfx.map((b, bIdx) => (
              <Sequence
                key={`dd-beat-${idx}-${bIdx}`}
                from={b.frame}
                durationInFrames={18}
              >
                <Audio src={staticFile(b.file)} volume={b.vol} />
              </Sequence>
            ))}

            {/* Lightweight ambient radial glow */}
            <AbsoluteFill
              style={{
                background: `radial-gradient(circle at 26% 42%, ${props.accentColor}1E 0%, transparent 56%)`,
                pointerEvents: "none",
              }}
            />

            {/* Left EXHIBIT monitor overlay + chapter context */}
            <div
              style={{
                position: "absolute",
                left: 68,
                top: 168,
                width: 820,
                display: "flex",
                flexDirection: "column",
                gap: 18,
                opacity: enter,
                transform: `translateX(${-cardSlide}px)`,
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: 462,
                  borderRadius: 18,
                  overflow: "hidden",
                  border: useSceneZackD ? "none" : theme.cardBorder,
                  boxShadow: useSceneZackD ? "none" : theme.cardShadow,
                  backgroundColor: useSceneZackD ? "transparent" : "#060913",
                  position: "relative",
                }}
              >
                {!useSceneZackD ? (
                  lackingBroll ? (
                    <ZackDStage
                      width={820}
                      height={462}
                      frame={frame}
                      fps={props.fps}
                      totalDurationInFrames={props.totalDurationInFrames}
                      runId={props.runId}
                      hookStyle={props.hookStyle}
                      accentColor={theme.accentPrimary}
                      visualMode={props.visualMode ?? undefined}
                      visualRig={props.visualRig ?? undefined}
                      environmentId={props.environmentId ?? undefined}
                      cutawayStyle={props.cutawayStyle ?? undefined}
                      lightingMood={props.lightingMood ?? undefined}
                      characterOutfitHex={props.characterOutfitHex ?? undefined}
                      xrayFocus={props.xrayFocus}
                      scenes={stageScenes}
                      showVignette={false}
                    />
                  ) : (
                    <SceneBackdrop
                      mediaFile={scene.mediaFile}
                      mediaType={scene.mediaType}
                      mediaFileAlt={scene.mediaFileAlt}
                      mediaTypeAlt={scene.mediaTypeAlt}
                      accentColor={theme.accentPrimary}
                      sceneIndex={idx}
                      durationInFrames={scene.durationInFrames}
                      cameraBeat={scene.cameraBeat}
                    />
                  )
                ) : null}
                {isXray ? (
                  <XrayRevealFX
                    cameraBeat={scene.cameraBeat}
                    sfx={scene.sfx}
                    sceneType={scene.scene_type}
                    durationInFrames={scene.durationInFrames}
                    accentColor={theme.accentPrimary}
                    hotColor={theme.accentHot}
                    xrayFocus={props.xrayFocus}
                    theme={theme}
                    compact
                  />
                ) : null}
                <div
                  style={{
                    position: "absolute",
                    top: 16,
                    left: 16,
                    padding: "6px 14px",
                    borderRadius: 999,
                    backgroundColor: "rgba(6, 9, 19, 0.85)",
                    border: `1px solid ${theme.accentPrimary}66`,
                    fontSize: 13,
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#F8FAFC",
                    textTransform: "uppercase",
                  }}
                >
                  {`EXHIBIT ${String(idx + 1).padStart(2, "0")} / ${String(props.scenes.length).padStart(2, "0")}`}
                </div>
              </div>

              <div
                style={{
                  padding: "20px 24px",
                  borderRadius: 14,
                  background: theme.cardBg,
                  border: theme.cardBorder,
                  borderLeft: `6px solid ${theme.accentHot}`,
                  boxShadow: theme.cardShadow,
                }}
              >
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 800,
                    letterSpacing: "0.09em",
                    color: theme.accentHot,
                    textTransform: "uppercase",
                    marginBottom: 6,
                  }}
                >
                  {scene.chapterTitle || `Part ${idx + 1}`}
                </div>
                <div
                  style={{
                    fontSize: 22,
                    lineHeight: 1.32,
                    fontWeight: 700,
                    color: theme.cardText,
                  }}
                >
                  {String(
                    scene.scene_type === "quote_highlight"
                      ? "Primary Source Evidence"
                      : scene.data.kicker ??
                          scene.data.eyebrow ??
                          scene.data.badge ??
                          scene.data.receipt_title ??
                          scene.data.grid_title ??
                          scene.data.split_title ??
                          scene.data.diagram_title ??
                          scene.data.table_title ??
                          scene.data.timeline_title ??
                          "Source-grounded consumer economics breakdown"
                  )}
                </div>
              </div>
            </div>

            {/* Right scaled visual proof deck reusing all 14 motion-graphics scene templates */}
            <div
              style={{
                position: "absolute",
                left: 995,
                top: -78,
                width: 1080,
                height: 1920,
                transform: `translateX(${cardSlide}px) scale(0.71)`,
                transformOrigin: "top left",
                opacity: enter,
              }}
            >
              <SceneBody scene={scene} accentColor={theme.accentPrimary} theme={theme} />
            </div>

            <SafeCaptions
              captions={scene.captions}
              accentColor={theme.accentPrimary}
              widescreen
              theme={theme}
            />
          </Sequence>
        );
      })}

      <WidescreenTopBar
        accentColor={theme.accentPrimary}
        seriesBadge={props.seriesBadge}
        chapterTitle={activeScene?.chapterTitle}
        theme={theme}
      />
    </AbsoluteFill>
  );
};
