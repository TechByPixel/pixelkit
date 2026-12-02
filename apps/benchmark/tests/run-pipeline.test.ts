import { describe, expect, it } from "vitest";
import { convert, CONVERT_DEFAULTS, frameSubject } from "@techbypixel/pixelkit";
import { sampleSource } from "../../../packages/pixelkit/test/test-images.ts";
import { clonePipeline, PIPELINE_PRESETS, type PipelineConfig } from "../src/lib/pipeline-config.ts";
import { presetPalette } from "../src/lib/preset-palettes.ts";
import { runPipeline } from "../src/lib/run-pipeline.ts";

const framed = frameSubject(sampleSource(), { targetHeight: 48, analysisFactor: 4 });
const auto = { colours: 12, presetId: null };

describe("pipeline 8 and the package", () => {
  it("gives exactly the pixels of convert() with the same settings", () => {
    const vote = PIPELINE_PRESETS.find((p) => p.id === "palette-vote")!;
    expect(vote.cleanup.contrast).toBe(CONVERT_DEFAULTS.cleanup.contrast);
    const fromBenchmark = runPipeline(framed, auto, vote).image;
    const fromPackage = convert(sampleSource(), { height: 48, analysisFactor: 4, colours: 12 }).image;
    expect([fromBenchmark.width, fromBenchmark.height]).toEqual([fromPackage.width, fromPackage.height]);
    expect(Array.from(fromBenchmark.data)).toEqual(Array.from(fromPackage.data));
  });
});

describe.each(PIPELINE_PRESETS)("preset $id", (preset: PipelineConfig) => {
  const out = runPipeline(framed, auto, preset);

  it("returns the frame size with alpha 0 or 255 only", () => {
    expect([out.image.width, out.image.height]).toEqual([framed.outWidth, framed.outHeight]);
    for (let p = 3; p < out.image.data.length; p += 4) expect([0, 255]).toContain(out.image.data[p + 0]);
    expect(out.metrics.semiTransparent).toBe(0);
    expect(out.metrics.opaquePixels).toBeGreaterThan(200);
  });

  it("stays within the colour budget", () => {
    expect(out.metrics.colours).toBeLessThanOrEqual(12);
    expect(out.metrics.colours).toBeGreaterThan(1);
  });

  it("gives the same pixels when run again", () => {
    expect(Array.from(runPipeline(framed, auto, preset).image.data)).toEqual(Array.from(out.image.data));
  });

  it("uses only colours of a ready-made palette when one is chosen", () => {
    const pico = presetPalette("pico-8")!;
    const allowed = new Set<number>();
    for (let j = 0; j < pico.size; j++) allowed.add((pico.rgb[j * 3] << 16) | (pico.rgb[j * 3 + 1] << 8) | pico.rgb[j * 3 + 2]);
    const { image } = runPipeline(framed, { colours: 12, presetId: "pico-8" }, preset);
    for (let p = 0; p < image.data.length; p += 4)
      if (image.data[p + 3]) expect(allowed.has((image.data[p] << 16) | (image.data[p + 1] << 8) | image.data[p + 2])).toBe(true);
  });
});

describe("pipeline options", () => {
  const vote = PIPELINE_PRESETS.find((p) => p.id === "palette-vote")!;
  const change = (edit: (c: PipelineConfig) => void) => {
    const config = clonePipeline(vote);
    edit(config);
    return runPipeline(framed, auto, config);
  };

  it("adds exactly the outline colour in outer mode and grows the visible area", () => {
    const plain = runPipeline(framed, auto, vote);
    const outlined = change((c) => (c.outline = { mode: "outer", colour: "#ff00ff" }));
    expect(outlined.metrics.opaquePixels).toBeGreaterThan(plain.metrics.opaquePixels);
    expect(outlined.metrics.colours).toBeLessThanOrEqual(plain.metrics.colours + 1);
  });

  it("produces fewer tiny clusters with cleanup than without", () => {
    const off = change((c) => (c.cleanup.enabled = false));
    const on = change((c) => (c.cleanup.enabled = true));
    expect(on.metrics.tinyClusterPct).toBeLessThanOrEqual(off.metrics.tinyClusterPct);
  });

  it("changes the result when an ordered dither is switched on", () => {
    const plain = change((c) => (c.cleanup.enabled = false));
    const dithered = change((c) => {
      c.cleanup.enabled = false;
      c.dither = { mode: "bayer-4", strength: 1 };
    });
    expect(Array.from(dithered.image.data)).not.toEqual(Array.from(plain.image.data));
  });

  it("reports a time for every stage", () => {
    const { timings } = runPipeline(framed, auto, PIPELINE_PRESETS.find((p) => p.id === "expand-palette-vote")!);
    expect(timings.total).toBeGreaterThan(0);
    expect(timings.expand + timings.downsample + timings.palette + timings.cleanup + timings.outline).toBeLessThanOrEqual(timings.total + 1);
  });
});
