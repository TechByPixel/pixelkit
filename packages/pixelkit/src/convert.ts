// The one-call API: an RGBA picture in, a pixel-art sprite out.
//
// Steps, in order: cut out the subject and resample it to `analysisFactor` × the output size; build a
// palette from it in OKLab (or take the caller's); let every output pixel vote for one palette colour
// among the analysis pixels of its cell; clean up lone pixels and tiny clusters; optionally add a
// 1-pixel outline. Nothing is averaged after the palette exists, so every output pixel is a palette
// colour and edges stay crisp. Same input and options always give the same pixels.

import type { CellGrid } from "./analysis-cells.ts";
import { downsamplePaletteVote } from "./downsample-palette-vote.ts";
import { paletteToHex, parseHex } from "./hex-colours.ts";
import { paletteFromRgb } from "./oklab-colour.ts";
import type { OrderedDitherMode } from "./ordered-dither.ts";
import { addOuterOutline } from "./outer-outline.ts";
import { quantizeOklab } from "./palette-quantizer-oklab.ts";
import { cleanupPixels, type CleanupSettings } from "./pixel-cleanup.ts";
import { measureQuality, type QualityMetrics } from "./quality-metrics.ts";
import { renderIndexed, type IndexedImage, type Palette, type Raster } from "./raster.ts";
import { FRAME_MARGIN, frameSubject } from "./subject-framing.ts";

/** Any RGBA image with straight alpha, 4 bytes per pixel row by row; the browser's ImageData fits. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

export interface ConvertOptions {
  /** Height of the output frame in pixels, including a transparent 2-pixel margin on every side. */
  height: number;
  /** Colours of the palette built from the image (2–256). Ignored when `palette` is given. */
  colours?: number;
  /** A fixed palette of "#rrggbb" colours to map onto instead of building one. */
  palette?: readonly string[];
  /** Analysis pixels per output pixel side (1–16). Lowered automatically when the source is smaller. */
  analysisFactor?: number;
  /** Remove lone pixels and tiny clusters that barely differ from their surroundings. `true` uses the defaults. */
  cleanup?: boolean | Partial<CleanupSettings>;
  /** Ordered dithering between the two colours a cell is split between. */
  dither?: "none" | OrderedDitherMode;
  /** 0–1. At 1 a cell alternates in proportion to the runner-up colour's share of the votes. */
  ditherStrength?: number;
  /** A 1-pixel outline of this colour around the subject. Its colour joins the palette. */
  outline?: false | { colour: string };
}

export interface ConvertResult {
  /** The sprite, `image.width` × `options.height`, alpha 0 or 255 only. */
  image: Raster<ArrayBuffer>;
  /** The same sprite as palette indices (-1 for transparent pixels) plus its palette. */
  indexed: IndexedImage;
  /** The palette as "#rrggbb", dark to light; the outline colour, when added, comes last. */
  palette: string[];
  /** Analysis factor actually used. */
  analysisFactor: number;
  metrics: QualityMetrics;
}

/** Default values of the optional settings. */
export const CONVERT_DEFAULTS = {
  colours: 32,
  analysisFactor: 8,
  cleanup: { contrast: 0.15, maxClusterSize: 2 },
  dither: "none",
  ditherStrength: 1,
} as const;

/** Largest palette, outline colour included, so an index always fits in one byte. */
const MAX_PALETTE = 256;

function integerIn(name: string, value: unknown, min: number, max: number = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new TypeError(`${name} must be a whole number, got ${String(value)}.`);
  if (value < min || value > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `at least ${min}` : `between ${min} and ${max}`;
    throw new RangeError(`${name} must be ${range}, got ${value}.`);
  }
  return value;
}

function numberIn(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${name} must be a number, got ${String(value)}.`);
  if (value < min || value > max) throw new RangeError(`${name} must be between ${min} and ${max}, got ${value}.`);
  return value;
}

/** A Raster view of the caller's image; the pixel bytes are not copied. */
function toRaster(image: RgbaImage): Raster {
  if (!image || typeof image !== "object") throw new TypeError("convert() needs an image with width, height and data.");
  const width = integerIn("image.width", image.width, 1);
  const height = integerIn("image.height", image.height, 1);
  const { data } = image;
  if (!(data instanceof Uint8ClampedArray || data instanceof Uint8Array)) throw new TypeError("image.data must be a Uint8ClampedArray or a Uint8Array of RGBA bytes.");
  if (data.length !== width * height * 4) throw new RangeError(`image.data holds ${data.length} bytes; a ${width}×${height} RGBA image needs ${width * height * 4}.`);
  const view = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  return { width, height, data: view };
}

interface Settings {
  height: number;
  analysisFactor: number;
  palette: Palette | null;
  colours: number;
  cleanup: CleanupSettings | null;
  dither: { mode: OrderedDitherMode; strength: number } | null;
  outline: string | null;
}

function resolveOptions(options: ConvertOptions): Settings {
  if (!options || typeof options !== "object") throw new TypeError("convert() needs an options object with at least { height }.");
  const height = integerIn("height", options.height, FRAME_MARGIN * 2 + 1);
  const analysisFactor = integerIn("analysisFactor", options.analysisFactor ?? CONVERT_DEFAULTS.analysisFactor, 1, 16);

  let outline: string | null = null;
  if (options.outline) {
    parseHex(options.outline.colour); // fail now rather than after the work
    outline = options.outline.colour;
  }
  const room = MAX_PALETTE - (outline ? 1 : 0);

  let palette: Palette | null = null;
  let colours: number = CONVERT_DEFAULTS.colours;
  if (options.palette !== undefined) {
    if (!Array.isArray(options.palette) || options.palette.length === 0) throw new TypeError("palette must be a non-empty array of \"#rrggbb\" colours.");
    if (options.palette.length > room) throw new RangeError(`palette may hold at most ${room} colours, got ${options.palette.length}.`);
    palette = paletteFromRgb(options.palette.flatMap((hex) => parseHex(hex)));
  } else colours = integerIn("colours", options.colours ?? CONVERT_DEFAULTS.colours, 2, room);

  let cleanup: CleanupSettings | null = null;
  if (options.cleanup !== false) {
    const given = typeof options.cleanup === "object" && options.cleanup ? options.cleanup : {};
    cleanup = {
      contrast: numberIn("cleanup.contrast", given.contrast ?? CONVERT_DEFAULTS.cleanup.contrast, 0, 1),
      maxClusterSize: integerIn("cleanup.maxClusterSize", given.maxClusterSize ?? CONVERT_DEFAULTS.cleanup.maxClusterSize, 1, 64),
    };
  }

  const mode = options.dither ?? CONVERT_DEFAULTS.dither;
  if (mode !== "none" && mode !== "bayer-4" && mode !== "bayer-8") throw new TypeError(`dither must be "none", "bayer-4" or "bayer-8", got ${JSON.stringify(mode)}.`);
  const strength = numberIn("ditherStrength", options.ditherStrength ?? CONVERT_DEFAULTS.ditherStrength, 0, 1);
  const dither = mode === "none" ? null : { mode, strength };

  return { height, analysisFactor, palette, colours, cleanup, dither, outline };
}

/** Convert an RGBA picture into a pixel-art sprite. Throws a TypeError or RangeError for invalid input. */
export function convert(image: RgbaImage, options: ConvertOptions): ConvertResult {
  const source = toRaster(image);
  const settings = resolveOptions(options);
  const framed = frameSubject(source, { targetHeight: settings.height, analysisFactor: settings.analysisFactor });
  const grid: CellGrid = { analysis: framed.analysis, factor: framed.factor, outWidth: framed.outWidth, outHeight: framed.outHeight };
  const palette = settings.palette ?? quantizeOklab(framed.analysis, settings.colours);
  let indexed = downsamplePaletteVote(grid, palette, { dither: settings.dither });
  if (settings.cleanup) indexed = cleanupPixels(indexed, settings.cleanup);
  if (settings.outline) indexed = addOuterOutline(indexed, settings.outline);
  const sprite = renderIndexed(indexed);
  return { image: sprite, indexed, palette: paletteToHex(indexed.palette), analysisFactor: framed.factor, metrics: measureQuality(sprite) };
}
