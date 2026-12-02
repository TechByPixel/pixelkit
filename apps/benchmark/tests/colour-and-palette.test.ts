// The benchmark's palette choices (RGB baselines, the package's OKLab quantizer, ready-made palettes) and its
// palette mapping with Bayer or Floyd–Steinberg dithering.

import { describe, expect, it } from "vitest";
import { paletteFromRgb } from "@techbypixel/pixelkit";
import { paint, type Rgb } from "../../../packages/pixelkit/test/test-images.ts";
import { buildPalette } from "../src/lib/palette-builder.ts";
import { mapToPalette } from "../src/lib/palette-mapping-and-dithering.ts";
import { QUANTIZERS, type QuantizerId } from "../src/lib/pipeline-config.ts";

const FOUR: Rgb[] = [[200, 40, 40], [40, 60, 200], [240, 220, 90], [20, 20, 30]];
const fourFlat = paint(40, 40, (x, y) => FOUR[(x < 20 ? 0 : 1) + (y < 20 ? 0 : 2)]);
const gradient = paint(64, 64, (x, y) => [x * 4, y * 4, 128]);

describe.each(QUANTIZERS.map((q) => q.id))("quantizer %s", (id: QuantizerId) => {
  it("finds the four colours of a four-colour image exactly", () => {
    const p = buildPalette(fourFlat, { colours: 4, presetId: null }, id);
    const found = new Set<string>();
    for (let j = 0; j < p.size; j++) found.add(`${p.rgb[j * 3]},${p.rgb[j * 3 + 1]},${p.rgb[j * 3 + 2]}`);
    expect(found).toEqual(new Set(FOUR.map((c) => c.join())));
  });

  it("never returns more colours than asked", () => {
    expect(buildPalette(gradient, { colours: 16, presetId: null }, id).size).toBeLessThanOrEqual(16);
  });

  it("gives the same palette every time", () => {
    const a = buildPalette(gradient, { colours: 24, presetId: null }, id);
    const b = buildPalette(gradient, { colours: 24, presetId: null }, id);
    expect(Array.from(a.rgb)).toEqual(Array.from(b.rgb));
  });
});

describe("palette settings", () => {
  it("uses a ready-made palette when one is named", () => {
    expect(buildPalette(gradient, { colours: 5, presetId: "pico-8" }, "kmeans-oklab").size).toBe(16);
  });
});

describe("mapping to a palette", () => {
  const blackWhite = paletteFromRgb([0, 0, 0, 255, 255, 255]);
  const grey = paint(16, 16, (x) => (x === 0 ? null : [128, 128, 128]));

  it("uses only palette indices and keeps transparent pixels transparent", () => {
    for (const mode of ["none", "bayer-4", "bayer-8", "floyd-steinberg"] as const) {
      const out = mapToPalette(grey, blackWhite, "oklab", { mode, strength: 1 });
      for (let i = 0; i < out.indices.length; i++) {
        if (i % 16 === 0) expect(out.indices[i]).toBe(-1);
        else expect([0, 1]).toContain(out.indices[i]);
      }
    }
  });

  it("dithers a mid grey into a mix of both colours, and not without dithering", () => {
    expect(new Set(mapToPalette(grey, blackWhite, "rgb", { mode: "none", strength: 1 }).indices).size).toBe(2);
    for (const mode of ["bayer-4", "floyd-steinberg"] as const) {
      const out = mapToPalette(grey, blackWhite, "rgb", { mode, strength: 1 });
      const white = out.indices.filter((c) => c === 1).length;
      const visible = out.indices.filter((c) => c >= 0).length;
      expect(white / visible).toBeGreaterThan(0.15);
      expect(white / visible).toBeLessThan(0.85);
    }
  });
});
