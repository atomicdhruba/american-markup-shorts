import React from "react";
import { CalculateMetadataFunction, Composition } from "remotion";
import { DeepDiveComposition } from "./DeepDiveComposition";
import { DEFAULT_SHORT_PROPS } from "./defaultProps";
import { ShortPropsSchema, type ShortProps } from "./schema";
import { ShortComposition } from "./ShortComposition";

const calculateMetadata: CalculateMetadataFunction<ShortProps> = ({ props }) => {
  return {
    durationInFrames: props.totalDurationInFrames,
    fps: props.fps,
    width: props.width,
    height: props.height,
  };
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ShortVideo"
        component={ShortComposition}
        durationInFrames={DEFAULT_SHORT_PROPS.totalDurationInFrames}
        fps={DEFAULT_SHORT_PROPS.fps}
        width={DEFAULT_SHORT_PROPS.width}
        height={DEFAULT_SHORT_PROPS.height}
        schema={ShortPropsSchema}
        defaultProps={DEFAULT_SHORT_PROPS}
        calculateMetadata={calculateMetadata}
      />
      <Composition
        id="DeepDiveVideo"
        component={DeepDiveComposition}
        durationInFrames={DEFAULT_SHORT_PROPS.totalDurationInFrames}
        fps={DEFAULT_SHORT_PROPS.fps}
        width={1920}
        height={1080}
        schema={ShortPropsSchema}
        defaultProps={{
          ...DEFAULT_SHORT_PROPS,
          width: 1920,
          height: 1080,
          seriesBadge: "AMERICAN MARKUP · DEEP DIVE",
        }}
        calculateMetadata={calculateMetadata}
      />
    </>
  );
};
