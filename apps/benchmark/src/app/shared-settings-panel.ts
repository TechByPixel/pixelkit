// The "Shared settings" panel: image choice, frame and palette settings, view settings, and the overrides
// that apply to every pipeline. Controls write into the shared `settings` object and report what changed.

import { ANALYSIS_FACTORS } from "../lib/pipeline-config.ts";
import { PRESET_PALETTES } from "../lib/preset-palettes.ts";
import { ZOOM_LEVELS, type SharedSettings, type ViewBackground } from "./benchmark-state.ts";
import { createField, createRange, createSelect, nextControlId } from "./form-controls.ts";
import { createSharedOverrideControls } from "./shared-override-controls.ts";
import type { InputEntry } from "./source-image-loading.ts";

export interface SharedPanelCallbacks {
  /** A setting that changes the conversion changed: schedule a run. */
  onRunChange(): void;
  /** Zoom or background changed: redraw only. */
  onViewChange(): void;
  onFileChosen(file: File): void;
}

export interface SharedSettingsPanel {
  root: HTMLElement;
  /** Adds an image to the select (once) and selects it. Does not schedule a run. */
  addImageOption(imageId: string, label: string): void;
}

const BACKGROUNDS: { value: ViewBackground; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "checker", label: "Checkerboard" },
];

export function createSharedSettingsPanel(
  settings: SharedSettings,
  inputs: InputEntry[],
  callbacks: SharedPanelCallbacks,
): SharedSettingsPanel {
  const targetHeight = createRange({
    label: "Frame height (px)",
    min: 16,
    max: 256,
    step: 1,
    value: settings.targetHeight,
    numberBox: true,
    onChange: (v) => {
      settings.targetHeight = v;
      callbacks.onRunChange();
    },
  });
  const colours = createRange({
    label: "Colours",
    min: 4,
    max: 128,
    step: 1,
    value: settings.colours,
    numberBox: true,
    onChange: (v) => {
      settings.colours = v;
      callbacks.onRunChange();
    },
  });

  // A fixed input brings its own frame height and colour count.
  const applyInputDefaults = (imageId: string): void => {
    const entry = inputs.find((input) => input.id === imageId);
    if (!entry) return;
    settings.targetHeight = entry.targetHeight;
    settings.colours = entry.colours;
    targetHeight.setValue(entry.targetHeight);
    colours.setValue(entry.colours);
  };

  const image = createSelect(
    "Image",
    inputs.map((input) => ({ value: input.id, label: input.label })),
    settings.imageId,
    (value) => {
      settings.imageId = value;
      applyInputDefaults(value);
      callbacks.onRunChange();
    },
  );
  applyInputDefaults(settings.imageId);

  const fileId = nextControlId("image-file");
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.id = fileId;
  fileInput.className = "visually-hidden";
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) callbacks.onFileChosen(file);
    fileInput.value = "";
  });
  const fileButton = document.createElement("label");
  fileButton.htmlFor = fileId;
  fileButton.className = "button";
  fileButton.textContent = "Open image file…";
  // A <label> is not focusable by itself; the visually hidden input keeps keyboard access and focus styles.
  image.field.querySelector(".field-controls")?.append(fileInput, fileButton);

  const palette = createSelect(
    "Palette",
    [{ value: "", label: "Built from the image" }, ...PRESET_PALETTES.map((p) => ({ value: p.id, label: p.name }))],
    settings.presetId ?? "",
    (value) => {
      settings.presetId = value === "" ? null : value;
      colours.setDisabled(settings.presetId !== null);
      callbacks.onRunChange();
    },
  );
  colours.setDisabled(settings.presetId !== null);

  const factor = createSelect(
    "Analysis factor K",
    ANALYSIS_FACTORS.map((k) => ({ value: String(k), label: String(k) })),
    String(settings.analysisFactor),
    (value) => {
      settings.analysisFactor = Number(value);
      callbacks.onRunChange();
    },
  );
  const zoom = createSelect(
    "Zoom",
    ZOOM_LEVELS.map((z) => ({ value: String(z), label: `×${z}` })),
    String(settings.zoom),
    (value) => {
      settings.zoom = Number(value);
      callbacks.onViewChange();
    },
  );
  const background = createSelect("Background", BACKGROUNDS, settings.background, (value) => {
    settings.background = BACKGROUNDS.find((b) => b.value === value)?.value ?? "dark";
    callbacks.onViewChange();
  });

  const root = document.createElement("aside");
  root.className = "settings-panel";
  const heading = document.createElement("h2");
  heading.textContent = "Shared settings";
  root.append(
    heading,
    image.field,
    targetHeight.field,
    colours.field,
    palette.field,
    factor.field,
    zoom.field,
    background.field,
    ...createSharedOverrideControls(settings, callbacks.onRunChange),
  );

  return {
    root,
    addImageOption(imageId, label): void {
      const exists = Array.from(image.select.options).some((option) => option.value === imageId);
      if (!exists) image.select.add(new Option(label, imageId));
      image.select.value = imageId;
      settings.imageId = imageId;
    },
  };
}
