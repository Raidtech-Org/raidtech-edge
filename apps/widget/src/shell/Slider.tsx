import { useEffect, useRef, useState } from "preact/hooks";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Called while dragging (throttled) and once on release. */
  onChange(value: number): void;
  format?(value: number): string;
  /**
   * "bar": a thick Android-style bar that fills as you drag, label and value inside it.
   * Default: a classic thin track with a round thumb.
   */
  variant?: "bar";
  /** Values the slider sticks to when dragged close to them (e.g. 100 %). */
  snap?: number[];
  /** Tick marks drawn on the bar (e.g. 100 on a 0..200 scale). */
  marks?: number[];
}

const THROTTLE_MS = 120;
/** How close (in % of the range) a value must be to snap. */
const SNAP_PCT = 2.5;

/** Touch-friendly range slider: keeps its own value while dragging, throttles what it sends. */
export function Slider({ label, value, min, max, onChange, format = (v) => String(v), variant, snap, marks }: SliderProps) {
  const [local, setLocal] = useState<number | null>(null);
  const lastSent = useRef(0);
  const trailing = useRef<number>();
  const release = useRef<number>();

  useEffect(
    () => () => {
      clearTimeout(trailing.current);
      clearTimeout(release.current);
    },
    [],
  );

  const send = (v: number, final: boolean) => {
    clearTimeout(trailing.current);
    const wait = THROTTLE_MS - (Date.now() - lastSent.current);
    if (final || wait <= 0) {
      lastSent.current = Date.now();
      onChange(v);
    } else {
      trailing.current = window.setTimeout(() => send(v, true), wait);
    }
  };

  const snapped = (v: number) => {
    const s = snap?.find((s) => Math.abs(s - v) <= ((max - min) * SNAP_PCT) / 100);
    return s ?? v;
  };

  const shown = local ?? value;
  const pctOf = (v: number) => ((v - min) / (max - min)) * 100;
  const input = (
    <input
      type="range"
      min={min}
      max={max}
      value={shown}
      aria-label={label}
      style={{ "--pct": `${pctOf(shown)}%` }}
      onInput={(e) => {
        const v = snapped(Number(e.currentTarget.value));
        clearTimeout(release.current);
        setLocal(v);
        send(v, false);
      }}
      onChange={(e) => {
        send(snapped(Number(e.currentTarget.value)), true);
        // Keep showing our value until the hub echoes it back.
        release.current = window.setTimeout(() => setLocal(null), 800);
      }}
    />
  );

  if (variant === "bar") {
    return (
      <label class="slider bar">
        <span class="slider-bar">
          {input}
          {marks?.map((m) => (
            <span key={m} class={`slider-mark${shown >= m ? " under" : ""}`} style={{ left: `${pctOf(m)}%` }} />
          ))}
          <span class="slider-bar-label">{label}</span>
          <output class="slider-bar-value">{format(shown)}</output>
        </span>
      </label>
    );
  }

  return (
    <label class="slider">
      <span class="slider-label">{label}</span>
      {input}
      <output class="slider-value">{format(shown)}</output>
    </label>
  );
}
