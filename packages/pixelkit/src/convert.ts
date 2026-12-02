// The one-call API: an RGBA picture in, a pixel-art sprite out.
//
// Steps, in order: cut out the subject and resample it to `analysisFactor` × the output size; build a
// palette from it in OKLab (or take the caller's); let every output pixel vote for one palette colour
// among the analysis pixels of its cell; clean up lone pixels and tiny clusters; optionally add a
// 1-pixel outline. Nothing is averaged after the palette exists, so every output pixel is a palette
// colour and edges stay crisp. Same input and options give the same pixels.

import type { CellGrid } from "./analysis-cells.ts";
import { downsamplePaletteVote } from "./downsample-palette-vote.ts";
import { paletteToHex, parseHex } from "./hex-colours.ts";
import { paletteFromRgb } from "./oklab-colour.ts";
import type { OrderedDitherMode } from "./ordered-dither.ts";
import { addOuterOutline } from "./outer-outline.ts";
import { quantizeOklab } from "./palette-quantizer-oklab.ts";
import { cleanupPixels, type CleanupSettings } from "./pixel-cleanup.ts";
import { measureQuality, type QualityMetrics } from "./quality-metrics.ts";
import { renderIndexed, type IndexedImage, type Palette, type Raster, type RgbaImage } from "./raster.ts";
import { FRAME_MARGIN, frameSubject } from "./subject-framing.ts";

export interface ConvertOptions {
  /** Height of the output frame in pixels (5–1024), including a transparent 2-pixel margin on every side. */
  height: number;
  /** Colours of the palette built from the image (2–256, or 2–255 with an outline). Ignored when `palette` is given. */
  colours?: number;
  /** A fixed palette of "#rrggbb" colours to map onto instead of building one. Kept in the order given. */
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
  /**
   * The palette as "#rrggbb": dark to light when built from the image, in the caller's order when given.
   * An outline colour that is not already in the palette is added last.
   */
  palette: string[];
  /** Analysis factor actually used. */
  analysisFactor: number;
  metrics: QualityMetrics;
}

/** Default values of the optional settings. Frozen. */
export const CONVERT_DEFAULTS = Object.freeze({
  colours: 32,
  analysisFactor: 8,
  cleanup: Object.freeze({ contrast: 0.15, maxClusterSize: 2 }),
  dither: "none",
  ditherStrength: 1,
} as const);

/** Largest frame width or height convert() produces, so a call cannot exhaust memory. */
export const MAX_FRAME_SIDE = 1024;

/** Largest palette, outline colour included, so an index always fits in one byte. */
const MAX_PALETTE = 256;

const OPTION_NAMES = ["height", "colours", "palette", "analysisFactor", "cleanup", "dither", "ditherStrength", "outline"];
const CLEANUP_NAMES = ["contrast", "maxClusterSize"];
const OUTLINE_NAMES = ["colour"];
/** Names people are likely to write instead of the real ones, which edit distance alone would not suggest. */
const OPTION_ALIASES: Record<string, string> = { colors: "colours", color: "colours", factor: "analysisFactor" };
const OUTLINE_ALIASES: Record<string, string> = { color: "colour" };

/** A value as it should appear in an error message. */
function describe(value: unknown): string {
  if (typeof value === "string") return `${JSON.stringify(value)} (a string)`;
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") return "an object";
  return String(value);
}

/** Edit distance between two short names, for "did you mean" hints. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/** Throw a TypeError for the first key of `object` that is not in `known`, suggesting the closest known name. */
function rejectUnknownKeys(object: object, known: string[], where: string, aliases: Record<string, string> = {}): void {
  for (const key of Object.keys(object)) {
    if (known.includes(key)) continue;
    let hint = aliases[key] ?? "";
    if (!hint) {
      const closest = [...known].sort((x, y) => distance(key, x) - distance(key, y))[0];
      hint = distance(key, closest) <= Math.max(2, Math.floor(closest.length / 3)) ? closest : "";
    }
    throw new TypeError(`Unknown ${where} ${JSON.stringify(key)}.${hint ? ` Did you mean ${JSON.stringify(hint)}?` : ""} Known: ${known.join(", ")}.`);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function integerIn(name: string, value: unknown, min: number, max: number = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new TypeError(`${name} must be a whole number, got ${describe(value)}.`);
  if (value < min || value > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `at least ${min}` : `between ${min} and ${max}`;
    throw new RangeError(`${name} must be ${range}, got ${value}.`);
  }
  return value;
}

function numberIn(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${name} must be a number, got ${describe(value)}.`);
  if (value < min || value > max) throw new RangeError(`${name} must be between ${min} and ${max}, got ${value}.`);
  return value;
}

/** parseHex, with the option's name in the error. */
function colourOption(name: string, value: unknown): [number, number, number] {
  if (typeof value === "string") {
    try {
      return parseHex(value);
    } catch {
      // fall through to the error below
    }
  }
  throw new TypeError(`${name} must be a colour written as "#rrggbb", got ${describe(value)}.`);
}

/** Byte arrays are recognised by their tag, so arrays made in another realm (an iframe, a vm context) work too. */
function byteArrayKind(value: unknown): "clamped" | "plain" | null {
  if (!ArrayBuffer.isView(value)) return null;
  const tag = Object.prototype.toString.call(value);
  return tag === "[object Uint8ClampedArray]" ? "clamped" : tag === "[object Uint8Array]" ? "plain" : null;
}

/** A Raster view of the caller's image; the pixel bytes are not copied. */
function toRaster(image: RgbaImage): Raster {
  if (typeof image !== "object" || image === null) throw new TypeError("convert() needs an image with width, height and data.");
  const width = integerIn("image.width", image.width, 1);
  const height = integerIn("image.height", image.height, 1);
  const kind = byteArrayKind(image.data);
  if (!kind) throw new TypeError(`image.data must be a Uint8ClampedArray or a Uint8Array of RGBA bytes, got ${describe(image.data)}.`);
  const data = image.data as Uint8ClampedArray | Uint8Array;
  if (data.length !== width * height * 4) throw new RangeError(`image.data holds ${data.length} bytes; a ${width}×${height} RGBA image needs ${width * height * 4}.`);
  const view = kind === "clamped" ? (data as Uint8ClampedArray) : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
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
  if (!isPlainObject(options)) throw new TypeError("convert() needs an options object with at least { height }.");
  rejectUnknownKeys(options, OPTION_NAMES, "option", OPTION_ALIASES);
  const height = integerIn("height", options.height, FRAME_MARGIN * 2 + 1, MAX_FRAME_SIDE);
  const analysisFactor = integerIn("analysisFactor", options.analysisFactor ?? CONVERT_DEFAULTS.analysisFactor, 1, 16);

  let outline: string | null = null;
  let outlineRgb: [number, number, number] | null = null;
  if (options.outline !== undefined && options.outline !== false) {
    if (!isPlainObject(options.outline)) throw new TypeError(`outline must be false or { colour: "#rrggbb" }, got ${describe(options.outline)}.`);
    rejectUnknownKeys(options.outline, OUTLINE_NAMES, "outline option", OUTLINE_ALIASES);
    outlineRgb = colourOption("outline.colour", options.outline.colour);
    outline = options.outline.colour;
  }

  let palette: Palette | null = null;
  let colours: number = CONVERT_DEFAULTS.colours;
  if (options.palette !== undefined) {
    if (!Array.isArray(options.palette) || options.palette.length === 0) throw new TypeError(`palette must be a non-empty array of "#rrggbb" colours, got ${describe(options.palette)}.`);
    const rgb = options.palette.flatMap((hex, i) => colourOption(`palette[${i}]`, hex));
    const outlineIsNew = outlineRgb !== null && !options.palette.some((_, i) => rgb[i * 3] === outlineRgb[0] && rgb[i * 3 + 1] === outlineRgb[1] && rgb[i * 3 + 2] === outlineRgb[2]);
    const room = MAX_PALETTE - (outlineIsNew ? 1 : 0);
    if (options.palette.length > room) throw new RangeError(`palette may hold at most ${room} colours${outlineIsNew ? " when an outline colour is added" : ""}, got ${options.palette.length}.`);
    palette = paletteFromRgb(rgb, { keepOrder: true });
  } else {
    // The outline colour may or may not end up equal to a generated colour, so keep a slot free for it.
    colours = integerIn("colours", options.colours ?? CONVERT_DEFAULTS.colours, 2, MAX_PALETTE - (outline ? 1 : 0));
  }

  let cleanup: CleanupSettings | null = null;
  if (options.cleanup === undefined || options.cleanup === true || isPlainObject(options.cleanup)) {
    const given = isPlainObject(options.cleanup) ? options.cleanup : {};
    rejectUnknownKeys(given, CLEANUP_NAMES, "cleanup option");
    cleanup = {
      contrast: numberIn("cleanup.contrast", given.contrast ?? CONVERT_DEFAULTS.cleanup.contrast, 0, 1),
      maxClusterSize: integerIn("cleanup.maxClusterSize", given.maxClusterSize ?? CONVERT_DEFAULTS.cleanup.maxClusterSize, 1, 64),
    };
  } else if (options.cleanup !== false) {
    throw new TypeError(`cleanup must be true, false or { contrast, maxClusterSize }, got ${describe(options.cleanup)}.`);
  }

  const mode = options.dither ?? CONVERT_DEFAULTS.dither;
  if (mode !== "none" && mode !== "bayer-4" && mode !== "bayer-8") throw new TypeError(`dither must be "none", "bayer-4" or "bayer-8", got ${describe(mode)}.`);
  const strength = numberIn("ditherStrength", options.ditherStrength ?? CONVERT_DEFAULTS.ditherStrength, 0, 1);
  const dither = mode === "none" ? null : { mode, strength };

  return { height, analysisFactor, palette, colours, cleanup, dither, outline };
}

/** Convert an RGBA picture into a pixel-art sprite. Throws a TypeError or RangeError for invalid input. */
export function convert(image: RgbaImage, options: ConvertOptions): ConvertResult {
  const source = toRaster(image);
  const settings = resolveOptions(options);
  const framed = frameSubject(source, { targetHeight: settings.height, analysisFactor: settings.analysisFactor, maxSide: MAX_FRAME_SIDE });
  const grid: CellGrid = { analysis: framed.analysis, factor: framed.factor, outWidth: framed.outWidth, outHeight: framed.outHeight };
  const palette = settings.palette ?? quantizeOklab(framed.analysis, settings.colours);
  let indexed = downsamplePaletteVote(grid, palette, { dither: settings.dither });
  if (settings.cleanup) indexed = cleanupPixels(indexed, settings.cleanup);
  if (settings.outline) indexed = addOuterOutline(indexed, settings.outline);
  const sprite = renderIndexed(indexed);
  return { image: sprite, indexed, palette: paletteToHex(indexed.palette), analysisFactor: framed.factor, metrics: measureQuality(sprite) };
}
