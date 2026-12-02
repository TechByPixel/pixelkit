// Per-pipeline downsampling controls of a card, editing the card's own config copy.

import { clonePipeline, DOWNSAMPLE_METHODS, type DownsampleMethod, type PipelineConfig } from "../lib/pipeline-config.ts";
import { createRange, createSelect } from "./form-controls.ts";

/** Methods that read the detail weight λ. */
const DETAIL_WEIGHT_METHODS: DownsampleMethod[] = ["dpid", "palette-vote"];

export interface PipelineCardSettings {
  root: HTMLElement;
  /** The card's live config (preset plus the edits made here). */
  getConfig(): PipelineConfig;
}

export function createPipelineCardSettings(preset: PipelineConfig, onChange: () => void): PipelineCardSettings {
  let config = clonePipeline(preset);

  const method = createSelect(
    "Downsampling",
    DOWNSAMPLE_METHODS.map((m) => ({ value: m.id, label: m.label })),
    config.downsample.method,
    (value) => {
      const found = DOWNSAMPLE_METHODS.find((m) => m.id === value);
      if (!found) return;
      config.downsample.method = found.id;
      syncEnabled();
      onChange();
    },
  );
  const detailPower = createRange({
    label: "Detail weight λ",
    min: 0,
    max: 2,
    step: 0.1,
    value: config.downsample.detailPower,
    format: (v) => v.toFixed(1),
    onChange: (v) => {
      config.downsample.detailPower = v;
      onChange();
    },
  });
  const outlineExpand = createRange({
    label: "Outline expansion (px)",
    min: 0,
    max: 1.5,
    step: 0.25,
    value: config.downsample.outlineExpand,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      config.downsample.outlineExpand = v;
      onChange();
    },
  });
  const centroids = createRange({
    label: "Clusters k",
    min: 2,
    max: 4,
    step: 1,
    value: config.downsample.centroids,
    onChange: (v) => {
      config.downsample.centroids = v;
      onChange();
    },
  });

  // λ only matters for detail-weighted methods, k only for k-centroid.
  function syncEnabled(): void {
    detailPower.setDisabled(!DETAIL_WEIGHT_METHODS.includes(config.downsample.method));
    centroids.setDisabled(config.downsample.method !== "k-centroid");
  }

  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset";
  reset.addEventListener("click", () => {
    config = clonePipeline(preset);
    method.select.value = config.downsample.method;
    detailPower.setValue(config.downsample.detailPower);
    outlineExpand.setValue(config.downsample.outlineExpand);
    centroids.setValue(config.downsample.centroids);
    syncEnabled();
    onChange();
  });

  const root = document.createElement("div");
  root.className = "card-settings";
  root.append(method.field, detailPower.field, outlineExpand.field, centroids.field, reset);
  syncEnabled();

  return { root, getConfig: () => config };
}
