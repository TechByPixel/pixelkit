# @techbypixel/pixelkit

Turn a high-detail picture (concept art, an AI-generated character, a render) into a clean pixel-art sprite, in the browser or in Node.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
![TypeScript](https://img.shields.io/badge/types-included-blue.svg)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)

Most "pixelate" filters shrink the picture by averaging colours, then reduce the palette. The result is a blurry, washed-out small image. PixelKit picks the palette first, at high resolution, and lets every output pixel **vote** for one palette colour. Nothing is averaged after that, so edges stay crisp, shading keeps its contrast, and every pixel is a palette colour. A cleanup pass then removes the lone pixels and tiny specks that make a sprite look noisy.

- **One call:** `convert(image, { height: 128 })`.
- **Exact constraints:** the requested height, at most the requested number of colours (plus the outline colour if you ask for one), alpha only 0 or 255.
- **Deterministic:** no random numbers; the same input and options give the same pixels on the same JavaScript engine.
- **Local:** pure TypeScript, no DOM, no dependencies, no network. Works in a page, a Web Worker or Node.
- **Composable:** the steps `convert()` is made of are exported too.

What it is not: PixelKit gives you a clean first draft at game resolution. It does not replace a pixel artist. Faces, eyes and very fine ornament usually still need a few pixels placed by hand.

## Install

```bash
npm install @techbypixel/pixelkit
```

The package is ESM only and ships its TypeScript declarations, which need TypeScript 5.7 or later.

## Quick start

### In the browser

```ts
import { convert } from "@techbypixel/pixelkit";

const bitmap = await createImageBitmap(file);
const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
const context = canvas.getContext("2d")!;
context.drawImage(bitmap, 0, 0);
const source = context.getImageData(0, 0, bitmap.width, bitmap.height);

const { image, palette, metrics } = convert(source, { height: 128, colours: 32 });

const sprite = new OffscreenCanvas(image.width, image.height);
sprite.getContext("2d")!.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
```

Run it in a Web Worker for large pictures so the page stays responsive. Show the sprite with `image-rendering: pixelated` when you enlarge it. A canvas stores colours premultiplied by alpha, so semi-transparent edge pixels can come back from `getImageData` a few levels off; fully opaque pixels are exact.

### In Node

PixelKit works on raw RGBA bytes, so use any PNG decoder. With [`fast-png`](https://github.com/image-js/fast-png):

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { decode, encode } from "fast-png";
import { convert } from "@techbypixel/pixelkit";

const png = decode(readFileSync("hero.png")); // expects an 8-bit RGBA PNG
const { image } = convert({ width: png.width, height: png.height, data: png.data as Uint8Array }, { height: 96 });
writeFileSync("hero-96px.png", encode({ width: image.width, height: image.height, data: new Uint8Array(image.data.buffer), channels: 4, depth: 8 }));
```

## Options

| Option | Default | Meaning |
|---|---|---|
| `height` | required | Height of the output frame in pixels, 5–1024, including a transparent 2-pixel margin on every side. The width follows the subject's proportions. |
| `colours` | `32` | Colours of the palette built from the picture: 2–256, or 2–255 with an outline. |
| `palette` | — | A fixed palette of `"#rrggbb"` colours to map onto instead; `colours` is then ignored. It is kept exactly as given, order and duplicates included, so palette index *i* is your colour *i*. |
| `analysisFactor` | `8` | Source pixels sampled per output pixel side, 1–16. Lowered automatically when the source is smaller. `4` was 1.2–1.8× faster in our measurements and looks almost the same. |
| `cleanup` | `{ contrast: 0.15, maxClusterSize: 2 }` | See [Cleanup](#cleanup). `true` uses the defaults, `false` turns it off. `contrast` 0–1, `maxClusterSize` 1–64. |
| `dither` | `"none"` | `"bayer-4"` or `"bayer-8"`: a cell split between two colours alternates between them in an ordered pattern. Stable across animation frames. |
| `ditherStrength` | `1` | 0–1. At 1 a cell alternates in proportion to the second colour's share of the votes. |
| `outline` | `false` | `{ colour: "#1a1626" }` draws a 1-pixel outline around the subject. The colour is added at the end of the palette unless the palette already has it. |

Invalid options throw a `TypeError` or `RangeError` that names the option and the value, and so do unknown option names: `colors: 8` fails with *Did you mean "colours"?*. A frame wider or taller than 1024 px (`MAX_FRAME_SIDE`) throws a `RangeError` before any work is done; a very wide subject at a large height can reach that limit on width alone.

### Cleanup

Cleanup works on the palette indices after the vote and repeats until nothing changes, at most 8 passes:

1. Opaque specks detached from the main subject are removed when they are smaller than 6 pixels or than 0.4% of the largest piece, whichever is larger. This step ignores contrast.
2. A pixel with no neighbour of its own colour, and at least 5 opaque neighbours, takes the commonest neighbouring colour when the two are closer than `contrast` (OKLab distance). A lone pixel that contrasts more, such as an eye glint, is kept, and so are pixels on the silhouette's edge, which have fewer opaque neighbours.
3. A cluster of up to `maxClusterSize` pixels, touching at least 3 pixels of other colours, joins the closest of them when it is closer than 0.8 × `contrast`.

## Result

```ts
interface ConvertResult {
  image: Raster;            // { width, height, data: Uint8ClampedArray } RGBA, alpha 0 or 255
  indexed: IndexedImage;    // the same sprite as palette indices (-1 = transparent) plus the palette
  palette: string[];        // "#rrggbb": dark to light when built, as given when you passed one; a new outline colour comes last
  analysisFactor: number;   // the factor actually used
  metrics: QualityMetrics;  // colours, opaquePixels, semiTransparent, orphanPct, tinyClusterPct, clustersPer1000
}
```

The metrics count how fragmented the sprite is. They are not a quality score: a flat blob with no detail scores perfectly. Look at the image.

## Tips

- **Pick the size for the detail.** A detail smaller than about one and a half output pixels cannot survive any conversion. If a 64 px result looks noisy, the picture has more ornament than 64 px can hold: try 96 or 128, or simplify the source.
- **24–32 colours** were enough for a detailed 128 px character in our tests; 48 and 64 added nothing visible. Portraits benefit from more.
- **Raise `cleanup.contrast`** (for example to 0.2) for flatter, cleaner areas; lower it to keep more texture.
- **An outline** makes a sprite stand out from busy backgrounds.
- **Same palette for many sprites:** build it once and pass it to every call (see below).

## Building blocks

`convert()` runs these steps in order. They are exported for callers who want to run them separately. Unlike `convert()`, they do not check their arguments.

| Function | Step |
|---|---|
| `frameSubject(image, { targetHeight, analysisFactor })` | Crops to the visible subject and resamples it to `analysisFactor` × the output size, in linear light with premultiplied alpha. |
| `quantizeOklab(raster, colours)` | Builds a palette by weighted k-means over a colour histogram in OKLab, started from a deterministic variance cut. |
| `downsamplePaletteVote(grid, palette, options)` | Each output pixel takes the palette colour that wins a vote of the pixels in its cell, weighted towards the cell centre. |
| `cleanupPixels(indexed, { contrast, maxClusterSize })` | The [cleanup](#cleanup) pass. |
| `addOuterOutline(indexed, "#rrggbb")` | Adds a 1-pixel outline. |
| `renderIndexed(indexed)`, `measureQuality(raster)` | Turns indices back into RGBA; counts colours and fragments. |

Colour helpers are exported as well: `srgbToOklab`, `oklabToSrgb`, `srgbToLinear`, `paletteFromRgb`, `paletteToHex`, `parseHex`, `nearestLab` and others.

One palette for a set of sprites, built from the first one:

```ts
import { convert, paletteToHex, quantizeOklab, frameSubject } from "@techbypixel/pixelkit";

const framed = frameSubject(heroFront, { targetHeight: 128, analysisFactor: 8 });
const shared = paletteToHex(quantizeOklab(framed.analysis, 32));
const sprites = [heroFront, heroBack, heroSide].map((picture) => convert(picture, { height: 128, palette: shared }));
```

## How it works

1. **Frame.** The subject is cut out by its alpha channel and resampled to `analysisFactor` times the output size, so each output pixel owns a square cell of source samples.
2. **Palette.** Colours are clustered in OKLab, a colour space where equal distances look roughly equally different, on a histogram of the framed subject.
3. **Vote.** Every analysis sample is matched to its nearest palette colour. Each output pixel takes the colour with the most votes in its cell; samples near the cell centre count more. A cell is visible when at least half of it is covered.
4. **Cleanup.** Low-contrast specks, lone pixels and tiny clusters are absorbed by their surroundings (see [Cleanup](#cleanup)).
5. **Outline** (optional).

These choices come from a benchmark of nine pipelines on the same pictures: nearest neighbour, channel median, box averages in sRGB and linear light, detail-weighted averaging (DPID), k-centroid, a contrast-based pick with outline expansion, and two voting variants. With cleanup on, nearest neighbour, k-centroid and voting, which choose one colour per cell, kept 92–102% of the source's light-dark contrast, while plain box averaging kept 73–83% at 64–96 px. Cleanup made the largest difference of any single step: it brought the share of pixels in clusters of one or two from 41–64% down to 5–24% for voting. The [benchmark page and scripts](https://github.com/TechByPixel/pixelkit/tree/main/apps/benchmark) are in the PixelKit repository.

## Limits

- Tested so far on detailed AI-generated character and weapon art. Other styles (flat vector art, photographs, 3D renders) have not been measured yet.
- A line thinner than about half an output pixel can lose the vote and disappear.
- Memory grows with the source picture: about 16 bytes per pixel of the subject's bounding box while framing, so a 4096 × 4096 picture needs roughly 270 MB extra whatever the output size. Scale very large pictures down before converting.
- No animation support yet: convert frames one by one with a shared `palette` to keep colours consistent.
- Results are reproducible byte for byte from the same decoded RGBA bytes on the same JavaScript engine. Bit-identical results across browser engines have not been tested yet, and different image decoders can give slightly different bytes for semi-transparent pixels of the same file.

## Compatibility

ES2022 JavaScript modules that use no DOM or Node APIs, so they run in modern browsers, Web Workers and Node.js 18 or later. Tested on Node.js 24 and Chromium. The type declarations need TypeScript 5.7 or later.

## License

[MIT](./LICENSE) © TechByPixel
