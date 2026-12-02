// Controls in the shared panel that override settings of every pipeline: four selects that can keep each pipeline's own value ("Per preset")
// and four values that always replace the preset's.

import { DITHER_MODES, OUTLINE_MODES, QUANTIZERS, type Choice } from "../lib/pipeline-config.ts";
import type { SharedSettings } from "./benchmark-state.ts";
import { createField, createRange, createSelect, nextControlId, type SelectOption } from "./form-controls.ts";

const KEEP_PRESET: SelectOption = { value: "", label: "Per preset" };

function choiceOptions<T extends string>(choices: Choice<T>[]): SelectOption[] {
  return [KEEP_PRESET, ...choices.map((c) => ({ value: c.id, label: c.label }))];
}

/** The choice with this id, or null for "Per preset" (or an unknown value). */
function findChoice<T extends string>(choices: Choice<T>[], value: string): T | null {
  return choices.find((c) => c.id === value)?.id ?? null;
}

/** Builds the override controls; each one writes into `settings` and then calls `onChange`. */
export function createSharedOverrideControls(settings: SharedSettings, onChange: () => void): HTMLElement[] {
  const quantizer = createSelect("Quantizer", choiceOptions(QUANTIZERS), "", (value) => {
    settings.quantizer = findChoice(QUANTIZERS, value);
    onChange();
  });
  const dither = createSelect("Dither", choiceOptions(DITHER_MODES), "", (value) => {
    settings.dither = findChoice(DITHER_MODES, value);
    onChange();
  });
  const outline = createSelect("Outline", choiceOptions(OUTLINE_MODES), "", (value) => {
    settings.outline = findChoice(OUTLINE_MODES, value);
    onChange();
  });
  const cleanupOptions = [KEEP_PRESET, { value: "on", label: "On" }, { value: "off", label: "Off" }];
  const cleanup = createSelect("Cleanup", cleanupOptions, "", (value) => {
    settings.cleanup = value === "on" ? true : value === "off" ? false : null;
    onChange();
  });

  const ditherStrength = createRange({
    label: "Dither strength",
    min: 0,
    max: 1,
    step: 0.05,
    value: settings.ditherStrength,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      settings.ditherStrength = v;
      onChange();
    },
  });
  const cleanupContrast = createRange({
    label: "Cleanup contrast threshold",
    min: 0.02,
    max: 0.3,
    step: 0.01,
    value: settings.cleanupContrast,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      settings.cleanupContrast = v;
      onChange();
    },
  });
  const maxCluster = createRange({
    label: "Max cluster size",
    min: 1,
    max: 4,
    step: 1,
    value: settings.cleanupMaxClusterSize,
    onChange: (v) => {
      settings.cleanupMaxClusterSize = v;
      onChange();
    },
  });

  const colourId = nextControlId("outline-colour");
  const colour = document.createElement("input");
  colour.type = "color";
  colour.id = colourId;
  colour.value = settings.outlineColour;
  colour.addEventListener("change", () => {
    settings.outlineColour = colour.value;
    onChange();
  });

  return [
    quantizer.field,
    dither.field,
    outline.field,
    cleanup.field,
    ditherStrength.field,
    cleanupContrast.field,
    maxCluster.field,
    createField("Outer outline colour", colourId, colour),
  ];
}
