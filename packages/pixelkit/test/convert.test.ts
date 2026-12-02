import { describe, expect, it } from "vitest";
import { convert, CONVERT_DEFAULTS, MAX_FRAME_SIDE, type ConvertOptions } from "../src/convert.ts";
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
    expect(run({ cleanup: false }).metrics.tinyClusterPct).toBeGreaterThan(run().metrics.tinyClusterPct);
    expect(Array.from(run({ cleanup: true }).image.data)).toEqual(Array.from(run().image.data));
  });

  it("reads a Uint8Array view that starts part-way into its buffer", () => {
    const padded = new Uint8Array(source.data.length + 16);
    padded.set(source.data, 16);
    const view = new Uint8Array(padded.buffer, 16, source.data.length);
    expect(Array.from(convert({ width: source.width, height: source.height, data: view }, { height: 48 }).image.data)).toEqual(Array.from(run().image.data));
  });

  it("keeps a fixed palette in the caller's order, duplicates included", () => {
    const palette = ["#f4f4f4", "#1a1c2c", "#b13e53", "#1a1c2c", "#3b5dc9"];
    const result = run({ palette });
    expect(result.palette).toEqual(palette);
    for (let i = 0; i < result.indexed.indices.length; i++) expect(result.indexed.indices[i]).not.toBe(3); // the later duplicate never wins a tie
  });

  it("does not add the outline colour again when the palette already has it", () => {
    const palette = ["#1a1c2c", "#b13e53", "#ef7d57"];
    expect(run({ palette, outline: { colour: "#1A1C2C" } }).palette).toEqual(palette);
    expect(run({ palette, outline: { colour: "#000000" } }).palette).toEqual([...palette, "#000000"]);
  });

  it("refuses a frame larger than MAX_FRAME_SIDE before doing the work", () => {
    expect(MAX_FRAME_SIDE).toBe(1024);
    expect(() => run({ height: 1025 })).toThrow(RangeError);
    const thinLine = paint(2000, 1, () => [200, 40, 40]);
    expect(() => convert(thinLine, { height: 64 })).toThrow(/limit is 1024 px/);
  });

  it("suggests the right name for an unknown option", () => {
    expect(() => run({ colors: 8 } as Partial<ConvertOptions>)).toThrow(/Unknown option "colors"\. Did you mean "colours"\?/);
    expect(() => run({ heigth: 48 } as Partial<ConvertOptions>)).toThrow(/Did you mean "height"\?/);
    expect(() => run({ cleanup: { contast: 0.2 } } as Partial<ConvertOptions>)).toThrow(/Unknown cleanup option "contast"\. Did you mean "contrast"\?/);
    expect(() => run({ outline: { color: "#000000" } } as unknown as Partial<ConvertOptions>)).toThrow(/Did you mean "colour"\?/);
  });

  it("names the option and the value in error messages", () => {
    expect(() => run({ height: "64" as unknown as number })).toThrow('height must be a whole number, got "64" (a string).');
    expect(() => run({ outline: true as unknown as false })).toThrow(/outline must be false or \{ colour/);
    expect(() => run({ palette: ["#000000", "red"] })).toThrow(/palette\[1\] must be a colour/);
    expect(() => run({ cleanup: null as unknown as boolean })).toThrow(/cleanup must be true, false or/);
  });

  it("freezes its defaults", () => {
    expect(Object.isFrozen(CONVERT_DEFAULTS)).toBe(true);
    expect(Object.isFrozen(CONVERT_DEFAULTS.cleanup)).toBe(true);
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
