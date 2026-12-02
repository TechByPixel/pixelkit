// Entry point of the benchmark page: builds the panel and cards, connects them to the worker, and runs the
// enabled pipelines (debounced) whenever a conversion setting changes.

import "./benchmark-page.css";
import { PIPELINE_PRESETS } from "../lib/pipeline-config.ts";
import { defaultSharedSettings, effectivePipelineConfig, frameSettingsOf, paletteSettingsOf } from "./benchmark-state.ts";
import { ConversionWorkerClient } from "./conversion-worker-client.ts";
import { createPipelineCard } from "./pipeline-card.ts";
import { createSharedSettingsPanel } from "./shared-settings-panel.ts";
import { createSourceImageCard } from "./source-image-card.ts";
import { fetchInputList, fileImageId, installPageFileDrop, type ImageSource } from "./source-image-loading.ts";

const RUN_DEBOUNCE_MS = 150;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function start(app: HTMLElement): Promise<void> {
  const inputs = await fetchInputList();
  if (inputs.length === 0) throw new Error("inputs.json lists no images");

  const settings = defaultSharedSettings();
  settings.imageId = inputs[0].id;
  const sources = new Map<string, ImageSource>(inputs.map((entry) => [entry.id, { kind: "input", entry }]));

  const sourceCard = createSourceImageCard();
  const cards = PIPELINE_PRESETS.map((preset) => createPipelineCard(preset, scheduleRun));
  const cardsById = new Map(cards.map((card) => [card.id, card]));

  const clearBusy = (): void => {
    sourceCard.setBusy(false);
    for (const card of cards) card.setBusy(false);
  };

  const client = new ConversionWorkerClient({
    onFramed: (message) => {
      sourceCard.setBusy(false);
      sourceCard.showFramed(message, settings.zoom);
    },
    onResult: (message) => {
      const card = cardsById.get(message.pipelineId);
      if (!card) return;
      card.setBusy(false);
      card.showResult(message, settings.zoom);
    },
    onError: (message) => {
      const card = message.pipelineId === null ? undefined : cardsById.get(message.pipelineId);
      if (card) {
        card.setBusy(false);
        card.showError(message.message);
      } else {
        // An error not tied to one pipeline ends the whole run.
        clearBusy();
        sourceCard.showError(message.message);
      }
    },
    onDone: clearBusy,
    onWorkerFailure: (message) => {
      clearBusy();
      sourceCard.showError(message);
    },
  });

  let debounceTimer: number | undefined;
  function scheduleRun(): void {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => void runNow(), RUN_DEBOUNCE_MS);
  }

  async function runNow(): Promise<void> {
    const runId = client.beginRun();
    const imageId = settings.imageId;
    const source = sources.get(imageId);
    if (!source) {
      sourceCard.showError(`Image ${imageId} not found`);
      return;
    }
    const enabled = cards.filter((card) => card.isEnabled());
    sourceCard.setBusy(true);
    for (const card of cards) card.setBusy(enabled.includes(card));
    try {
      await client.ensureLoaded(imageId, source);
    } catch (error) {
      if (client.isLatest(runId)) {
        clearBusy();
        sourceCard.showError(`Could not read the image: ${errorText(error)}`);
      }
      return;
    }
    // A newer run may have started while the image was decoding.
    if (!client.isLatest(runId)) return;
    client.run({
      runId,
      imageId,
      frame: frameSettingsOf(settings),
      palette: paletteSettingsOf(settings),
      pipelines: enabled.map((card) => effectivePipelineConfig(card.getConfig(), settings)),
    });
  }

  const applyView = (): void => {
    document.body.dataset.background = settings.background;
    sourceCard.setZoom(settings.zoom);
    for (const card of cards) card.setZoom(settings.zoom);
  };

  const addFile = (file: File): void => {
    const imageId = fileImageId(file);
    sources.set(imageId, { kind: "file", file });
    panel.addImageOption(imageId, file.name);
    scheduleRun();
  };

  const panel = createSharedSettingsPanel(settings, inputs, {
    onRunChange: scheduleRun,
    onViewChange: applyView,
    onFileChosen: addFile,
  });
  installPageFileDrop(addFile);

  const results = document.createElement("main");
  results.className = "results";
  results.append(sourceCard.root, ...cards.map((card) => card.root));
  app.replaceChildren(panel.root, results);

  applyView();
  void runNow();
}

const app = document.getElementById("app");
if (app) {
  start(app).catch((error: unknown) => {
    const message = document.createElement("p");
    message.className = "card-error";
    message.setAttribute("role", "alert");
    message.textContent = `The page could not start: ${errorText(error)}`;
    app.replaceChildren(message);
  });
}
