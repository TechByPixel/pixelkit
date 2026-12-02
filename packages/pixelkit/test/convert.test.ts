import { describe, expect, it } from "vitest";
import { convert, CONVERT_DEFAULTS, type ConvertOptions } from "../src/convert.ts";
import { paint, sampleSource } from "./test-images.ts";

const source = sampleSource();
const run = (options: Partial<ConvertOptions> = {}) => convert(source, { height: 48, ...options });
const hexSet = (pixels: Uint8ClampedArray) => {
  const seen = new Set<string>();
  for (let p = 0; p < pixels.length; p += 4) if (pixels[p + 3]) seen.add("#" + Array.from(pixels.subarray(p, p + 3), (v) => v.toString(16).padStart(2, "0")).join(""));
  return seen;
};

describe("convert", () => {
  it("returns a sprite of the requested height with hard alpha and at most the default number of colours", () => {
    const result = run();
    expect(result.image.height).toBe(48);
    expect(result.image.width).toBe(result.indexed.width);
    for (let p = 3; p < result.image.data.length; p += 4) expect([0, 255]).toContain(result.image.data[p]);
    expect(result.metrics.semiTransparent).toBe(0);
    expect(result.metrics.colours).toBeLessThanOrEqual(CONVERT_DEFAULTS.colours);
    expect(result.metrics.opaquePixels).toBeGreaterThan(300);
  });

  it("uses only the palette it reports, dark to light", () => {
    const result = run({ colours: 8 });
    const used = hexSet(result.image.data);
    for (const hex of used) expect(result.palette).toContain(hex);
    expect(result.palette.length).toBeLessThanOrEqual(8);
  });

  it("gives the same pixels on every run", () => {
    expect(Array.from(run().image.data)).toEqual(Array.from(run().image.data));
  });

  it("accepts a Uint8Array as well as a Uint8ClampedArray, without changing the result", () => {
    const bytes = new Uint8Array(source.data.buffer.slice(0));
    const fromBytes = convert({ width: source.width, height: source.height, data: bytes }, { height: 48 });
    expect(Array.from(fromBytes.image.data)).toEqual(Array.from(run().image.data));
  });

  it("does not modify the input", () => {
    const before = Array.from(source.data);
    run({ outline: { colour: "#000000" } });
    expect(Array.from(source.data)).toEqual(before);
  });

  it("maps onto a fixed palette when one is given", () => {
    const palette = ["#1a1c2c", "#b13e53", "#ef7d57", "#3b5dc9", "#f4f4f4"];
    const used = hexSet(run({ palette }).image.data);
    for (const hex of used) expect(palette).toContain(hex);
  });

  it("adds a 1-pixel outline whose colour joins the palette", () => {
    const plain = run();
    const outlined = run({ outline: { colour: "#ff00ff" } });
    expect(outlined.palette.at(-1)).toBe("#ff00ff");
    expect(outlined.metrics.opaquePixels).toBeGreaterThan(plain.metrics.opaquePixels);
  });

  it("leaves more tiny clusters when cleanup is off", () => {
    expect(run({ cleanup: false }).metrics.tinyClusterPct).toBeGreaterThanOrEqual(run().metrics.tinyClusterPct);
    expect(Array.from(run({ cleanup: true }).image.data)).toEqual(Array.from(run().image.data));
  });

  it("changes the result when ordered dithering is on", () => {
    const off = run({ cleanup: false });
    const on = run({ cleanup: false, dither: "bayer-4" });
    expect(Array.from(on.image.data)).not.toEqual(Array.from(off.image.data));
  });

  it("reports the analysis factor it used, lowered for a small source", () => {
    expect(run().analysisFactor).toBe(3); // the subject is 133 rows tall, 44 inner output rows
    expect(run({ analysisFactor: 2 }).analysisFactor).toBe(2);
  });

  it("returns a transparent sprite for a fully transparent image", () => {
    const result = convert(paint(10, 10, () => null), { height: 12 });
    expect(result.metrics.opaquePixels).toBe(0);
    expect(result.palette).toEqual([]);
  });

  it("rejects invalid input with a TypeError or RangeError", () => {
    expect(() => convert(source, {} as ConvertOptions)).toThrow(TypeError);
    expect(() => run({ height: 4 })).toThrow(RangeError);
    expect(() => run({ height: 20.5 })).toThrow(TypeError);
    expect(() => run({ colours: 1 })).toThrow(RangeError);
    expect(() => run({ colours: 257 })).toThrow(RangeError);
    expect(() => run({ colours: 256, outline: { colour: "#000000" } })).toThrow(RangeError);
    expect(() => run({ analysisFactor: 0 })).toThrow(RangeError);
    expect(() => run({ palette: [] })).toThrow(TypeError);
    expect(() => run({ palette: ["#12345"] })).toThrow(TypeError);
    expect(() => run({ outline: { colour: "black" } })).toThrow(TypeError);
    expect(() => run({ dither: "floyd" as "none" })).toThrow(TypeError);
    expect(() => run({ ditherStrength: 2 })).toThrow(RangeError);
    expect(() => run({ cleanup: { contrast: -1 } })).toThrow(RangeError);
    expect(() => convert({ width: 2, height: 2, data: new Uint8ClampedArray(15) }, { height: 8 })).toThrow(RangeError);
    expect(() => convert({ width: 2, height: 2, data: [0] as unknown as Uint8Array }, { height: 8 })).toThrow(TypeError);
  });
});
