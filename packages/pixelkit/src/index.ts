// Public API of @techbypixel/pixelkit.
//
// Most callers need only `convert()`. The building blocks below are the same functions `convert()` is made
// of, for callers who want to run the steps themselves (for example to keep one palette for many images).

export { convert, CONVERT_DEFAULTS, MAX_FRAME_SIDE, type ConvertOptions, type ConvertResult } from "./convert.ts";

// Building blocks, in pipeline order.
export { frameSubject, FRAME_MARGIN, type FrameSettings, type FramedSubject } from "./subject-framing.ts";
export { quantizeOklab } from "./palette-quantizer-oklab.ts";
export { downsamplePaletteVote, type PaletteVoteOptions } from "./downsample-palette-vote.ts";
export { cellCoverage, COVERAGE_VISIBLE, type CellGrid } from "./analysis-cells.ts";
export { orderedThreshold, type OrderedDitherMode } from "./ordered-dither.ts";
export { cleanupPixels, type CleanupSettings } from "./pixel-cleanup.ts";
export { addOuterOutline } from "./outer-outline.ts";
export { measureQuality, type QualityMetrics } from "./quality-metrics.ts";

// Images and palettes.
export { createRaster, renderIndexed, TRANSPARENT, VISIBLE_ALPHA, type IndexedImage, type Palette, type Raster, type RgbaImage } from "./raster.ts";
export { paletteToHex, parseHex } from "./hex-colours.ts";

// Colour maths.
export {
  linearToOklab,
  linearToSrgbByte,
  nearestLab,
  nearestRgb,
  oklabToLinear,
  oklabToSrgb,
  paletteDistance,
  paletteFromLab,
  paletteFromRgb,
  rasterToOklab,
  srgbToLinear,
  srgbToOklab,
  type ColourSpace,
} from "./oklab-colour.ts";
