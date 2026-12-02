// Connected regions of equal value on a pixel grid. Used by cleanup (alpha islands, tiny colour clusters)
// and by the quality metrics.

export interface Components {
  /** Component number per pixel, -1 for ignored pixels. */
  labels: Int32Array;
  /** Pixel count per component. */
  sizes: number[];
}

const NEIGHBOURS_4 = [-1, 0, 1, 0, 0, -1, 0, 1];
const NEIGHBOURS_8 = [-1, 0, 1, 0, 0, -1, 0, 1, -1, -1, 1, -1, -1, 1, 1, 1];

/**
 * Label regions of touching pixels that share the same key. Pixels with a negative key are ignored.
 * `eight` also counts diagonal neighbours as touching.
 */
export function labelComponents(keys: ArrayLike<number>, width: number, height: number, eight: boolean): Components {
  const total = width * height;
  const labels = new Int32Array(total).fill(-1);
  const sizes: number[] = [];
  const stack = new Int32Array(total);
  const steps = eight ? NEIGHBOURS_8 : NEIGHBOURS_4;
  for (let start = 0; start < total; start++) {
    const key = keys[start];
    if (key < 0 || labels[start] >= 0) continue;
    const label = sizes.length;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const i = stack[--top];
      count++;
      const x = i % width;
      const y = (i - x) / width;
      for (let s = 0; s < steps.length; s += 2) {
        const nx = x + steps[s];
        const ny = y + steps[s + 1];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (labels[n] >= 0 || keys[n] !== key) continue;
        labels[n] = label;
        stack[top++] = n;
      }
    }
    sizes.push(count);
  }
  return { labels, sizes };
}
