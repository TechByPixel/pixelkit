// The "Ảnh gốc" card: the framed subject at analysis resolution, scaled smoothly to the output size × zoom.

import type { WorkerResponse } from "../worker/worker-protocol.ts";
import { drawRgba, setDisplaySize } from "./pixel-canvas.ts";

type FramedMessage = Extract<WorkerResponse, { type: "framed" }>;

export interface SourceImageCard {
  root: HTMLElement;
  showFramed(message: FramedMessage, zoom: number): void;
  setZoom(zoom: number): void;
  setBusy(busy: boolean): void;
  /** Shows a message that concerns the whole run (image load, worker failure); null clears it. */
  showError(message: string | null): void;
}

export function createSourceImageCard(): SourceImageCard {
  const root = document.createElement("section");
  root.className = "card source-card";

  const title = document.createElement("h2");
  title.textContent = "Ảnh gốc";

  const area = document.createElement("div");
  area.className = "image-area";
  const canvas = document.createElement("canvas");
  canvas.className = "smooth";
  area.append(canvas);

  const info = document.createElement("p");
  info.className = "card-info";

  const error = document.createElement("p");
  error.className = "card-error";
  error.setAttribute("role", "alert");
  error.hidden = true;

  root.append(title, area, info, error);

  let outWidth = 0;
  let outHeight = 0;

  const setZoom = (zoom: number): void => {
    if (outWidth > 0) setDisplaySize(canvas, outWidth * zoom, outHeight * zoom);
  };

  const showError = (message: string | null): void => {
    error.hidden = message === null;
    error.textContent = message ?? "";
  };

  return {
    root,
    showFramed(message, zoom): void {
      drawRgba(canvas, message.width, message.height, message.data);
      outWidth = message.outWidth;
      outHeight = message.outHeight;
      setZoom(zoom);
      info.textContent =
        `Phân tích ${message.width}×${message.height} px · khung ${message.outWidth}×${message.outHeight} px · ` +
        `K thực tế ${message.factor}`;
      showError(null);
    },
    setZoom,
    setBusy(busy): void {
      root.classList.toggle("busy", busy);
    },
    showError,
  };
}
