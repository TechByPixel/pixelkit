// Owns the conversion worker: sends each image once, starts runs, and drops every response that does not
// belong to the latest run.

import type { WorkerRequest, WorkerResponse } from "../worker/worker-protocol.ts";
import { decodeImageSource, type ImageSource } from "./source-image-loading.ts";

type ResponseOf<T extends WorkerResponse["type"]> = Extract<WorkerResponse, { type: T }>;
export type RunRequest = Omit<Extract<WorkerRequest, { type: "run" }>, "type">;

export interface WorkerClientHandlers {
  onFramed(message: ResponseOf<"framed">): void;
  onResult(message: ResponseOf<"result">): void;
  onError(message: ResponseOf<"error">): void;
  onDone(message: ResponseOf<"done">): void;
  /** The worker itself failed (failed to start, threw outside a run, or sent something unreadable). */
  onWorkerFailure(message: string): void;
}

const RESPONSE_TYPES = new Set(["framed", "result", "error", "done"]);

function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.type === "string" && RESPONSE_TYPES.has(v.type) && typeof v.runId === "number";
}

export class ConversionWorkerClient {
  private readonly worker: Worker;
  private readonly handlers: WorkerClientHandlers;
  private latestRunId = 0;
  /** Images already sent (or being decoded and sent) to the worker, by imageId. */
  private readonly loads = new Map<string, Promise<void>>();

  constructor(handlers: WorkerClientHandlers) {
    this.handlers = handlers;
    this.worker = new Worker(new URL("../worker/convert-worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<unknown>) => this.receive(event.data));
    this.worker.addEventListener("error", (event) => {
      event.preventDefault();
      this.handlers.onWorkerFailure(event.message || "The worker failed with an unknown error");
    });
    this.worker.addEventListener("messageerror", () => this.handlers.onWorkerFailure("Could not read a message from the worker"));
  }

  /** Reserves a new run id; responses to any earlier run are ignored from now on. */
  beginRun(): number {
    this.latestRunId += 1;
    return this.latestRunId;
  }

  isLatest(runId: number): boolean {
    return runId === this.latestRunId;
  }

  /** Decodes and sends the image once per imageId. A failed load is forgotten so it can be retried. */
  ensureLoaded(imageId: string, source: ImageSource): Promise<void> {
    const existing = this.loads.get(imageId);
    if (existing) return existing;
    const pending = decodeImageSource(source).then((image) => {
      const request: WorkerRequest = { type: "load", imageId, ...image };
      this.worker.postMessage(request, [image.data]);
    });
    pending.catch(() => this.loads.delete(imageId));
    this.loads.set(imageId, pending);
    return pending;
  }

  run(request: RunRequest): void {
    const message: WorkerRequest = { type: "run", ...request };
    this.worker.postMessage(message);
  }

  private receive(data: unknown): void {
    if (!isWorkerResponse(data)) {
      this.handlers.onWorkerFailure("The worker sent a message outside the protocol");
      return;
    }
    if (!this.isLatest(data.runId)) return;
    switch (data.type) {
      case "framed":
        this.handlers.onFramed(data);
        break;
      case "result":
        this.handlers.onResult(data);
        break;
      case "error":
        this.handlers.onError(data);
        break;
      case "done":
        this.handlers.onDone(data);
        break;
    }
  }
}
