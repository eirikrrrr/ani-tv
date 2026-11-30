// Pixel-art effects (PVFX Foundry, CC0: public/fx/LICENSE.txt) played from
// their sprite sheets on a canvas, frame by frame with each frame's own
// duration, scaled by whole numbers without smoothing.

import { useEffect, useRef, type CSSProperties } from "react";
import sheets from "../fx.json";

export type FxName = keyof typeof sheets;
type Sheet = { w: number; h: number; cols: number; pivot: number[]; loop: boolean; ms: number[] };

const images = new Map<string, HTMLImageElement>();
function image(name: string): HTMLImageElement {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.src = `/fx/${name}.png`;
    images.set(name, img);
  }
  return img;
}
/** Loads the sheets ahead of time (no blank first frames). */
export const preloadFx = (names: FxName[]) => names.forEach((n) => image(n));

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function Fx(props: {
  name: FxName;
  /** whole-number scale (pixel art stays sharp) */
  scale?: number;
  /** repeat; defaults to the effect's own loop flag */
  loop?: boolean;
  /** start after this many ms */
  delay?: number;
  onEnd?: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  const sheet = sheets[props.name] as Sheet;
  const scale = props.scale ?? 3;
  const ref = useRef<HTMLCanvasElement>(null);
  const onEnd = useRef(props.onEnd);
  onEnd.current = props.onEnd;
  const loop = props.loop ?? sheet.loop;

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.imageSmoothingEnabled = false;
    const img = image(props.name);
    const total = sheet.ms.reduce((a, b) => a + b, 0);
    let raf = 0;
    let start = 0;
    let last = -1;
    let finished = false;
    const draw = (i: number) => {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, (i % sheet.cols) * sheet.w, Math.floor(i / sheet.cols) * sheet.h, sheet.w, sheet.h, 0, 0, sheet.w * scale, sheet.h * scale);
    };
    const tick = (now: number) => {
      if (!start) start = now + (props.delay ?? 0);
      let t = now - start;
      if (t < 0 || !img.complete) {
        raf = requestAnimationFrame(tick);
        return;
      }
      if (reduced() && !loop) {
        // no motion: show the brightest moment, then end
        draw(Math.floor(sheet.ms.length / 2));
        if (!finished) {
          finished = true;
          setTimeout(() => onEnd.current?.(), 400);
        }
        return;
      }
      if (t >= total) {
        if (!loop) {
          ctx.clearRect(0, 0, c.width, c.height);
          if (!finished) {
            finished = true;
            onEnd.current?.();
          }
          return;
        }
        t %= total;
      }
      let i = 0;
      while (t >= sheet.ms[i]) t -= sheet.ms[i++];
      if (i !== last) {
        draw(i);
        last = i;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.name, scale, loop, props.delay, sheet]);

  return (
    <canvas
      ref={ref}
      width={sheet.w * scale}
      height={sheet.h * scale}
      aria-hidden
      className={`pixelated pointer-events-none ${props.className ?? ""}`}
      style={props.style}
    />
  );
}
