// The benchmark page's worker: keeps the decoded source images, frames the subject once per run, and runs
// the requested pipelines one at a time so the page can show each result as soon as it is ready.
// See worker-protocol.ts for the message contract.

import { runPipeline } from "../lib/run-pipeline.ts";
import { frameSubject, type FramedSubject, type Raster } from "@techbypixel/pixelkit";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.ts";

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const sources = new Map<string, Raster>();

/** The framed subject of the last run; every pipeline of a run, and often the next run, uses the same one. */
let lastFrame: { key: string; framed: FramedSubject } | null = null;
let latestRun = 0;

/** Give queued messages a chance to arrive, so a newer run can replace the one in progress. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function run(message: Extract<WorkerRequest, { type: "run" }>): Promise<void> {
  const { runId } = message;
  const source = sources.get(message.imageId);
  if (!source) {
    scope.postMessage({ type: "error", runId, pipelineId: null, message: `Image ${message.imageId} was not loaded.` }, []);
    return;
  }

  const key = `${message.imageId}|${message.frame.targetHeight}|${message.frame.analysisFactor}`;
  let frameMs = 0;
  if (!lastFrame || lastFrame.key !== key) {
    const started = performance.now();
    lastFrame = { key, framed: frameSubject(source, message.frame) };
    frameMs = performance.now() - started;
  }
  const { framed } = lastFrame;
  const copy = framed.analysis.data.slice();
  scope.postMessage(
    { type: "framed", runId, width: framed.analysis.width, height: framed.analysis.height, data: copy.buffer, outWidth: framed.outWidth, outHeight: framed.outHeight, factor: framed.factor },
    [copy.buffer],
  );

  for (const config of message.pipelines) {
    await pause();
    if (latestRun !== runId) return;
    try {
      const out = runPipeline(framed, message.palette, config);
      out.timings.frame = frameMs;
      const data = out.image.data;
      scope.postMessage(
        { type: "result", runId, pipelineId: config.id, width: out.image.width, height: out.image.height, data: data.buffer as ArrayBuffer, paletteRgb: out.indexed.palette.rgb.slice(), metrics: out.metrics, timings: out.timings },
        [data.buffer as ArrayBuffer],
      );
    } catch (error) {
      scope.postMessage({ type: "error", runId, pipelineId: config.id, message: error instanceof Error ? error.message : String(error) }, []);
    }
  }
  if (latestRun === runId) scope.postMessage({ type: "done", runId }, []);
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === "load") {
    sources.set(message.imageId, { width: message.width, height: message.height, data: new Uint8ClampedArray(message.data) });
    if (lastFrame?.key.startsWith(`${message.imageId}|`)) lastFrame = null;
    return;
  }
  latestRun = message.runId;
  void run(message);
};
