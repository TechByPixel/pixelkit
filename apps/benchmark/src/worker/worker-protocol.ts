// Messages between the benchmark page and the conversion worker.
//
// The page sends each source image once (`load`), then a `run` whenever settings change. For one run the
// worker answers with one `framed` (the cropped source every pipeline works from), one `result` or `error`
// per pipeline in the order given, then `done`. When a newer `run` arrives the worker drops the rest of the
// older one, so the page must ignore any message whose `runId` is not its latest.

import type { FrameSettings, PaletteSettings, PipelineConfig } from "../lib/pipeline-config.ts";
import type { QualityMetrics, StageTimings } from "../lib/pipeline-result.ts";

export type WorkerRequest =
  | {
      type: "load";
      imageId: string;
      width: number;
      height: number;
      /** RGBA bytes, straight alpha; transferred. */
      data: ArrayBuffer;
    }
  | {
      type: "run";
      runId: number;
      imageId: string;
      frame: FrameSettings;
      palette: PaletteSettings;
      /** Fully resolved configs (preset plus whatever the page changed), in display order. */
      pipelines: PipelineConfig[];
    };

export type WorkerResponse =
  | {
      type: "framed";
      runId: number;
      /** The cropped subject at analysis resolution: RGBA bytes, transferred. Show it as "the original". */
      width: number;
      height: number;
      data: ArrayBuffer;
      /** Size of every pipeline's output for this run. */
      outWidth: number;
      outHeight: number;
      /** Analysis factor actually used (may be lower than requested for a small source). */
      factor: number;
    }
  | {
      type: "result";
      runId: number;
      pipelineId: string;
      /** Output at native resolution: RGBA bytes with alpha 0 or 255, transferred. */
      width: number;
      height: number;
      data: ArrayBuffer;
      /** r, g, b per palette colour. */
      paletteRgb: Uint8Array;
      metrics: QualityMetrics;
      timings: StageTimings;
    }
  | { type: "error"; runId: number; pipelineId: string | null; message: string }
  | { type: "done"; runId: number };
