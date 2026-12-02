// What a pipeline is, as plain JSON-compatible data: which downsampling method, which quantizer, and the
// dither, cleanup and outline settings. The nine presets below are the pipelines the benchmark compares.
// Labels are in Vietnamese because the benchmark page is read by the project owner.

export type DownsampleMethod =
  | "nearest"
  | "cell-median"
  | "box-srgb"
  | "box-linear"
  | "dpid"
  | "k-centroid"
  | "contrast-pick"
  | "palette-vote";

export type QuantizerId = "median-cut-rgb" | "median-cut-kmeans-rgb" | "kmeans-oklab";
export type DitherMode = "none" | "bayer-4" | "bayer-8" | "floyd-steinberg";
export type OutlineMode = "none" | "outer" | "selective";

export interface DownsampleSettings {
  method: DownsampleMethod;
  /** Extra weight for source pixels that differ from their surroundings (DPID exponent; also used by palette-vote). 0–2, 0 = off. */
  detailPower: number;
  /** Widen dark and bright features before downsampling, in output pixels. 0–1.5, 0 = off. */
  outlineExpand: number;
  /** Colour groups per cell for k-centroid. 2–4. */
  centroids: number;
}

export interface DitherSettings {
  mode: DitherMode;
  /** 0–1. */
  strength: number;
}

export interface OutlineSettings {
  mode: OutlineMode;
  /** "#rrggbb", used by the "outer" mode. */
  colour: string;
}

export interface CleanupSettings {
  enabled: boolean;
  /** Largest OKLab distance at which a lone pixel or tiny cluster still counts as noise. 0.02–0.30. */
  contrast: number;
  /** Clusters of at most this many pixels are candidates for merging. 1–4. */
  maxClusterSize: number;
}

export interface PipelineConfig {
  id: string;
  name: string;
  description: string;
  downsample: DownsampleSettings;
  quantizer: QuantizerId;
  dither: DitherSettings;
  outline: OutlineSettings;
  cleanup: CleanupSettings;
}

/** Settings shared by every pipeline of one benchmark run. */
export interface FrameSettings {
  /** Height of the output frame in pixels, including a 2-pixel margin on every side. 16–256. */
  targetHeight: number;
  /** Source samples per output pixel side before downsampling: 4, 8 or 12. Lowered automatically for small sources. */
  analysisFactor: number;
}

export interface PaletteSettings {
  /** Colours of a generated palette. 4–128. Ignored when `presetId` is set. */
  colours: number;
  /** Id of a ready-made palette from preset-palettes.ts, or null to build the palette from the image. */
  presetId: string | null;
}

export interface Choice<T extends string> {
  id: T;
  label: string;
}

export const DOWNSAMPLE_METHODS: Choice<DownsampleMethod>[] = [
  { id: "nearest", label: "Nearest (điểm ở tâm ô)" },
  { id: "cell-median", label: "Trung vị từng kênh trong ô" },
  { id: "box-srgb", label: "Trung bình ô (sRGB)" },
  { id: "box-linear", label: "Trung bình ô (ánh sáng tuyến tính)" },
  { id: "dpid", label: "DPID (trung bình có trọng số chi tiết)" },
  { id: "k-centroid", label: "K-centroid (cụm lớn nhất trong ô)" },
  { id: "contrast-pick", label: "Chọn theo tương phản" },
  { id: "palette-vote", label: "Palette trước + bỏ phiếu" },
];

export const QUANTIZERS: Choice<QuantizerId>[] = [
  { id: "median-cut-rgb", label: "Median cut (RGB)" },
  { id: "median-cut-kmeans-rgb", label: "Median cut + k-means (RGB, của pixel-tools)" },
  { id: "kmeans-oklab", label: "K-means (OKLab)" },
];

export const DITHER_MODES: Choice<DitherMode>[] = [
  { id: "none", label: "Không dither" },
  { id: "bayer-4", label: "Bayer 4×4" },
  { id: "bayer-8", label: "Bayer 8×8" },
  { id: "floyd-steinberg", label: "Floyd–Steinberg" },
];

export const OUTLINE_MODES: Choice<OutlineMode>[] = [
  { id: "none", label: "Không viền" },
  { id: "outer", label: "Viền ngoài 1 px, một màu" },
  { id: "selective", label: "Viền chọn lọc (màu tối hơn cùng hue)" },
];

export const ANALYSIS_FACTORS = [4, 8, 12];
export const DEFAULT_OUTLINE_COLOUR = "#1a1626";

const noDither: DitherSettings = { mode: "none", strength: 0.5 };
const noOutline: OutlineSettings = { mode: "none", colour: DEFAULT_OUTLINE_COLOUR };
// 0.15 is also the default of @techbypixel/pixelkit's convert(), so pipeline 8 shows what the package does.
const cleanupOff: CleanupSettings = { enabled: false, contrast: 0.15, maxClusterSize: 2 };
const cleanupOn: CleanupSettings = { enabled: true, contrast: 0.15, maxClusterSize: 2 };

function preset(
  id: string,
  name: string,
  description: string,
  downsample: Partial<DownsampleSettings> & { method: DownsampleMethod },
  quantizer: QuantizerId,
  cleanup: CleanupSettings,
): PipelineConfig {
  return {
    id,
    name,
    description,
    downsample: { detailPower: 0, outlineExpand: 0, centroids: 2, ...downsample },
    quantizer,
    dither: { ...noDither },
    outline: { ...noOutline },
    cleanup: { ...cleanup },
  };
}

/**
 * The pipelines the benchmark compares, in display order. 1–3 are baselines as they exist today, so they
 * run without cleanup; 4–9 are the candidates and all get the same cleanup, so they differ only in how
 * they downsample. The page can switch cleanup on or off for all nine at once.
 */
export const PIPELINE_PRESETS: PipelineConfig[] = [
  preset("nearest", "1 · Nearest", "Lấy điểm ở tâm ô rồi gom màu. Baseline ngây thơ, không cleanup.", { method: "nearest" }, "kmeans-oklab", cleanupOff),
  preset("pixel-tools-today", "2 · pixel-tools hiện tại", "Trung vị từng kênh trong ô, median cut + k-means trên RGB, không cleanup.", { method: "cell-median" }, "median-cut-kmeans-rgb", cleanupOff),
  preset("classic-resize-quantize", "3 · Thu nhỏ + gom màu kinh điển", "Trung bình ô trong sRGB, median cut trên RGB, không cleanup. Cách của đa số bộ lọc.", { method: "box-srgb" }, "median-cut-rgb", cleanupOff),
  preset("linear-average", "4 · Trung bình tuyến tính", "Trung bình ô trong ánh sáng tuyến tính, k-means OKLab, cleanup.", { method: "box-linear" }, "kmeans-oklab", cleanupOn),
  preset("dpid", "5 · DPID", "Trung bình có trọng số chi tiết (λ = 1), k-means OKLab, cleanup.", { method: "dpid", detailPower: 1 }, "kmeans-oklab", cleanupOn),
  preset("k-centroid", "6 · K-centroid", "K-means trong từng ô, lấy tâm cụm đông nhất, rồi k-means OKLab, cleanup.", { method: "k-centroid", centroids: 2 }, "kmeans-oklab", cleanupOn),
  preset("expand-contrast-pick", "7 · Nới nét + chọn theo tương phản", "Nới nét tối và sáng, rồi lấy cực trị độ sáng khi ô lệch; cleanup. Viết lại từ ý tưởng PixelOE.", { method: "contrast-pick", outlineExpand: 0.5 }, "kmeans-oklab", cleanupOn),
  preset("palette-vote", "8 · Palette trước + bỏ phiếu", "Palette dựng trên ảnh lớn, mỗi ô bỏ phiếu chọn một màu; cleanup.", { method: "palette-vote" }, "kmeans-oklab", cleanupOn),
  preset("expand-palette-vote", "9 · Nới nét + bỏ phiếu", "Như pipeline 8, có nới nét trước khi bỏ phiếu.", { method: "palette-vote", outlineExpand: 0.5 }, "kmeans-oklab", cleanupOn),
];

/** A deep copy, so the page can change one pipeline's settings without touching the preset. */
export function clonePipeline(config: PipelineConfig): PipelineConfig {
  return {
    ...config,
    downsample: { ...config.downsample },
    dither: { ...config.dither },
    outline: { ...config.outline },
    cleanup: { ...config.cleanup },
  };
}
