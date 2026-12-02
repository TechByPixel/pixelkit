// sRGB byte → linear light as a lookup table, for the benchmark's per-pixel loops. Built from the package's
// srgbToLinear() so both use the same numbers.

import { srgbToLinear } from "@techbypixel/pixelkit";

export const SRGB_TO_LINEAR: Float32Array = Float32Array.from({ length: 256 }, (_, v) => srgbToLinear(v));
