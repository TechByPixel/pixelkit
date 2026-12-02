// The page's shared settings and how they turn a pipeline card's config into the effective config sent to
// the worker. Kept free of DOM code so the assembly rules live in one place.

import {
  clonePipeline,
  DEFAULT_OUTLINE_COLOUR,
  type DitherMode,
  type FrameSettings,
  type OutlineMode,
  type PaletteSettings,
  type PipelineConfig,
  type QuantizerId,
} from "../lib/pipeline-config.ts";

export type ViewBackground = "dark" | "light" | "checker";

export const ZOOM_LEVELS = [2, 3, 4, 6, 8];

export interface SharedSettings {
  imageId: string;
  targetHeight: number;
  colours: number;
  /** Ready-made palette id, or null to build the palette from the image. */
  presetId: string | null;
  analysisFactor: number;
  zoom: number;
  background: ViewBackground;
  /** null = keep each pipeline's own value ("Theo preset"). */
  quantizer: QuantizerId | null;
  dither: DitherMode | null;
  outline: OutlineMode | null;
  cleanup: boolean | null;
  /** These four always replace the preset's value. */
  ditherStrength: number;
  cleanupContrast: number;
  cleanupMaxClusterSize: number;
  outlineColour: string;
}

export function defaultSharedSettings(): SharedSettings {
  return {
    imageId: "",
    targetHeight: 128,
    colours: 48,
    presetId: null,
    analysisFactor: 8,
    zoom: 4,
    background: "dark",
    quantizer: null,
    dither: null,
    outline: null,
    cleanup: null,
    ditherStrength: 0.5,
    cleanupContrast: 0.15,
    cleanupMaxClusterSize: 2,
    outlineColour: DEFAULT_OUTLINE_COLOUR,
  };
}

/** A deep copy of the card's config with the shared overrides applied. Never mutates the input. */
export function effectivePipelineConfig(config: PipelineConfig, shared: SharedSettings): PipelineConfig {
  const result = clonePipeline(config);
  if (shared.quantizer !== null) result.quantizer = shared.quantizer;
  if (shared.dither !== null) result.dither.mode = shared.dither;
  if (shared.outline !== null) result.outline.mode = shared.outline;
  if (shared.cleanup !== null) result.cleanup.enabled = shared.cleanup;
  result.dither.strength = shared.ditherStrength;
  result.cleanup.contrast = shared.cleanupContrast;
  result.cleanup.maxClusterSize = shared.cleanupMaxClusterSize;
  result.outline.colour = shared.outlineColour;
  return result;
}

export function frameSettingsOf(shared: SharedSettings): FrameSettings {
  return { targetHeight: shared.targetHeight, analysisFactor: shared.analysisFactor };
}

export function paletteSettingsOf(shared: SharedSettings): PaletteSettings {
  return { colours: shared.colours, presetId: shared.presetId };
}
