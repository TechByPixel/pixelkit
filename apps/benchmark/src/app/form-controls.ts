// Small DOM builders for labelled form controls, so every input has a <label for> tied to it.

let controlCounter = 0;

/** A unique, deterministic element id for a control. */
export function nextControlId(prefix: string): string {
  controlCounter += 1;
  return `${prefix}-${controlCounter}`;
}

/** A labelled row: label on top, the control (or a group of controls) under it. */
export function createField(labelText: string, controlId: string, ...controls: HTMLElement[]): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "field";
  const label = document.createElement("label");
  label.htmlFor = controlId;
  label.textContent = labelText;
  const row = document.createElement("div");
  row.className = "field-controls";
  row.append(...controls);
  field.append(label, row);
  return field;
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectControl {
  field: HTMLDivElement;
  select: HTMLSelectElement;
}

export function createSelect(
  labelText: string,
  options: SelectOption[],
  value: string,
  onChange: (value: string) => void,
): SelectControl {
  const id = nextControlId("select");
  const select = document.createElement("select");
  select.id = id;
  for (const option of options) select.add(new Option(option.label, option.value));
  select.value = value;
  select.addEventListener("change", () => onChange(select.value));
  return { field: createField(labelText, id, select), select };
}

export interface RangeOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Show an editable number box next to the slider instead of a read-only value. */
  numberBox?: boolean;
  /** Text of the read-only value display. */
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

export interface RangeControl {
  field: HTMLDivElement;
  getValue(): number;
  /** Set the value without firing onChange. */
  setValue(value: number): void;
  setDisabled(disabled: boolean): void;
}

/** A slider, optionally paired with a number box; both stay in sync and values are clamped to the range. */
export function createRange(options: RangeOptions): RangeControl {
  const id = nextControlId("range");
  const range = document.createElement("input");
  range.type = "range";
  range.id = id;
  range.min = String(options.min);
  range.max = String(options.max);
  range.step = String(options.step);

  const format = options.format ?? ((v: number) => String(v));
  let current = options.value;
  let numberInput: HTMLInputElement | null = null;
  let output: HTMLOutputElement | null = null;

  const show = (): void => {
    range.value = String(current);
    if (numberInput) numberInput.value = String(current);
    if (output) output.value = format(current);
  };
  const clamp = (v: number): number => Math.min(options.max, Math.max(options.min, v));
  // Snap to the step and drop binary float noise (0.15000000000000002 -> 0.15).
  const snap = (v: number): number => Number((Math.round(v / options.step) * options.step).toFixed(6));
  const commit = (v: number): void => {
    const next = clamp(v);
    if (next === current) return;
    current = next;
    show();
    options.onChange(current);
  };

  range.addEventListener("input", () => commit(Number(range.value)));

  let extra: HTMLElement;
  if (options.numberBox) {
    const box = document.createElement("input");
    box.type = "number";
    box.min = range.min;
    box.max = range.max;
    box.step = range.step;
    box.setAttribute("aria-label", options.label);
    // While typing, only accept complete in-range values; on blur, clamp whatever was typed.
    box.addEventListener("input", () => {
      const v = box.valueAsNumber;
      if (Number.isFinite(v) && v >= options.min && v <= options.max) commit(snap(v));
    });
    box.addEventListener("change", () => {
      const v = box.valueAsNumber;
      if (Number.isFinite(v)) commit(snap(v));
      show();
    });
    numberInput = box;
    extra = box;
  } else {
    const out = document.createElement("output");
    out.htmlFor.add(id);
    output = out;
    extra = out;
  }
  show();

  return {
    field: createField(options.label, id, range, extra),
    getValue: () => current,
    setValue(v: number): void {
      current = clamp(v);
      show();
    },
    setDisabled(disabled: boolean): void {
      range.disabled = disabled;
      if (numberInput) numberInput.disabled = disabled;
    },
  };
}
