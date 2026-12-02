// What one pipeline run returns, besides the image itself. Types only, shared by the pipelines, the worker
// protocol and the benchmark page. The metrics are the package's.

export type { QualityMetrics } from "@techbypixel/pixelkit";

/** Milliseconds per stage of one pipeline run. `frame` is 0 when the framed source was reused. */
export interface StageTimings {
  frame: number;
  expand: number;
  downsample: number;
  palette: number;
  cleanup: number;
  outline: number;
  total: number;
}
