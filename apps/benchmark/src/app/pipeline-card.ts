// One card per pipeline: include checkbox, the result at 1× and at the zoom, palette swatches, metrics,
// per-pipeline settings, and busy/error state.

import type { PipelineConfig } from "../lib/pipeline-config.ts";
import type { WorkerResponse } from "../worker/worker-protocol.ts";
import { nextControlId } from "./form-controls.ts";
import { copyCanvas, drawRgba, setDisplaySize } from "./pixel-canvas.ts";
import { createPipelineCardSettings } from "./pipeline-card-settings.ts";

type ResultMessage = Extract<WorkerResponse, { type: "result" }>;

export interface PipelineCard {
  root: HTMLElement;
  id: string;
  isEnabled(): boolean;
  getConfig(): PipelineConfig;
  showResult(message: ResultMessage, zoom: number): void;
  showError(message: string): void;
  setZoom(zoom: number): void;
  setBusy(busy: boolean): void;
}

/** A labelled image slot ("1×" / "×4"). */
function createView(): { root: HTMLElement; caption: HTMLElement; canvas: HTMLCanvasElement } {
  const root = document.createElement("figure");
  root.className = "result-view";
  const caption = document.createElement("figcaption");
  const area = document.createElement("div");
  area.className = "image-area";
  const canvas = document.createElement("canvas");
  canvas.className = "pixelated";
  area.append(canvas);
  root.append(caption, area);
  return { root, caption, canvas };
}

export function createPipelineCard(preset: PipelineConfig, onChange: () => void): PipelineCard {
  const root = document.createElement("section");
  root.className = "card pipeline-card";

  const header = document.createElement("div");
  header.className = "card-header";
  const checkboxId = nextControlId(`include-${preset.id}`);
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.id = checkboxId;
  checkbox.checked = true;
  checkbox.addEventListener("change", onChange);
  const title = document.createElement("label");
  title.htmlFor = checkboxId;
  title.className = "card-title";
  title.textContent = preset.name;
  header.append(checkbox, title);

  const description = document.createElement("p");
  description.className = "card-description";
  description.textContent = preset.description;

  const native = createView();
  native.caption.textContent = "1×";
  const zoomed = createView();
  const views = document.createElement("div");
  views.className = "result-views";
  views.append(native.root, zoomed.root);

  const swatches = document.createElement("div");
  swatches.className = "swatches";

  const metrics = document.createElement("p");
  metrics.className = "card-info";

  const error = document.createElement("p");
  error.className = "card-error";
  error.setAttribute("role", "alert");
  error.hidden = true;

  const settings = createPipelineCardSettings(preset, onChange);
  root.append(header, description, views, swatches, metrics, error, settings.root);

  let pixelWidth = 0;
  let pixelHeight = 0;

  const setZoom = (zoom: number): void => {
    zoomed.caption.textContent = `×${zoom}`;
    if (pixelWidth > 0) setDisplaySize(zoomed.canvas, pixelWidth * zoom, pixelHeight * zoom);
  };

  const renderSwatches = (paletteRgb: Uint8Array): void => {
    swatches.replaceChildren();
    for (let i = 0; i + 2 < paletteRgb.length; i += 3) {
      const swatch = document.createElement("span");
      const colour = `rgb(${paletteRgb[i]}, ${paletteRgb[i + 1]}, ${paletteRgb[i + 2]})`;
      swatch.style.backgroundColor = colour;
      swatch.title = colour;
      swatches.append(swatch);
    }
  };

  return {
    root,
    id: preset.id,
    isEnabled: () => checkbox.checked,
    getConfig: settings.getConfig,
    showResult(message, zoom): void {
      drawRgba(native.canvas, message.width, message.height, message.data);
      copyCanvas(native.canvas, zoomed.canvas);
      pixelWidth = message.width;
      pixelHeight = message.height;
      setDisplaySize(native.canvas, pixelWidth, pixelHeight);
      setZoom(zoom);
      renderSwatches(message.paletteRgb);
      const m = message.metrics;
      metrics.textContent =
        `${m.colours} colours · orphans ${m.orphanPct.toFixed(1)}% · tiny clusters ${m.tinyClusterPct.toFixed(1)}% · ` +
        `${Math.round(message.timings.total)} ms`;
      error.hidden = true;
      error.textContent = "";
    },
    showError(message): void {
      error.hidden = false;
      error.textContent = message;
    },
    setZoom,
    setBusy(busy): void {
      root.classList.toggle("busy", busy);
    },
  };
}
