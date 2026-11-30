// The arcade's backdrop: a night city in pixel art, drawn in code (no
// third-party art) at a low resolution and scaled up without smoothing:
// stars, a red moon (a sun by day), clouds, two rows of buildings with lit
// windows, a torii gate and a stone floor. The current time sits in the sky.

import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";

/** one scene pixel = this many screen pixels */
const PX = 4;

/** Deterministic random numbers (same skyline every time). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function draw(c: HTMLCanvasElement, w: number, h: number) {
  const day = false;
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const r = rng(7);
  const rect = (x: number, y: number, ww: number, hh: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(Math.round(x), Math.round(y), Math.round(ww), Math.round(hh));
  };
  // sky in bands (pixel-art gradients have steps)
  // the top band stays transparent: the sky melts into the arcade's background
  const bands = ["", "#0f0c26", "#141131", "#1a163d", "#211b4a"];
  bands.forEach((col, i) => col && rect(0, (i * h) / bands.length, w, h / bands.length + 1, col));
  // stars
  if (!day)
    for (let i = 0; i < w / 3; i++) {
      const x = r() * w;
      const y = r() * h * 0.55;
      rect(x, y, 1, 1, r() > 0.85 ? "#ffffff" : "#8d86c9");
    }
  // the moon / sun (right side) with a halo
  const mx = w * 0.8;
  const my = h * 0.28;
  const mr = Math.max(7, Math.round(h * 0.12));
  for (let y = -mr - 3; y <= mr + 3; y++)
    for (let x = -mr - 3; x <= mr + 3; x++) {
      const d = Math.sqrt(x * x + y * y);
      if (d <= mr) rect(mx + x, my + y, 1, 1, day ? (d > mr - 2 ? "#ffd23f" : "#fff2a8") : d > mr - 2 ? "#b3101f" : x + y < -mr / 2 ? "#ff5a5f" : "#e5162a");
      else if (d <= mr + 3 && (x + y) % 2 === 0) rect(mx + x, my + y, 1, 1, day ? "#fff2a8" : "#5a1030");
    }
  // clouds: a few flat pixel puffs
  const cloud = (x: number, y: number, len: number) => {
    const col = day ? "#e8efff" : "#2c2656";
    rect(x, y, len, 2, col);
    rect(x + 2, y - 1, len - 5, 1, col);
    rect(x + 4, y - 2, len - 10, 1, col);
  };
  for (let i = 0; i < 4; i++) cloud(r() * w * 0.9, h * (0.12 + r() * 0.25), 14 + r() * 20);
  // far buildings
  const ground = h - 9;
  const city = (base: string, lit: string, minH: number, maxH: number, gapMin: number) => {
    let x = -2;
    while (x < w) {
      const bw = 6 + Math.floor(r() * 12);
      const bh = minH + Math.floor(r() * (maxH - minH));
      rect(x, ground - bh, bw, bh, base);
      // windows
      for (let wy = ground - bh + 3; wy < ground - 3; wy += 3)
        for (let wx = x + 2; wx < x + bw - 2; wx += 3) if (r() > (day ? 0.85 : 0.72)) rect(wx, wy, 1, 1, lit);
      // a roof detail now and then
      if (r() > 0.7) rect(x + Math.floor(bw / 2), ground - bh - 3, 1, 3, base);
      x += bw + gapMin + Math.floor(r() * 3);
    }
  };
  city(day ? "#3a4f8a" : "#17142f", day ? "#c8d6ff" : "#3d3670", h * 0.25, h * 0.55, 1);
  city(day ? "#26345f" : "#0f0c22", day ? "#ffe9a8" : "#e5a13d", h * 0.15, h * 0.4, 2);
  // torii gate (right), dark red
  const tx = w * 0.72;
  const tw = Math.max(20, Math.round(w * 0.07));
  const th = Math.round(h * 0.42);
  const red = day ? "#a8202c" : "#6b0f1d";
  rect(tx, ground - th, tw, 2, red);
  rect(tx - 3, ground - th - 2, tw + 6, 2, red);
  rect(tx + 2, ground - th + 5, tw - 4, 1, red);
  rect(tx + 3, ground - th, 2, th, red);
  rect(tx + tw - 5, ground - th, 2, th, red);
  // the stone floor
  rect(0, ground, w, h - ground, day ? "#2a2f45" : "#14122a");
  for (let x = 0; x < w; x += 8) {
    rect(x, ground, 1, h - ground, day ? "#1d2133" : "#0b0a1a");
    rect(x + 4, ground + 4, 1, h - ground - 4, day ? "#1d2133" : "#0b0a1a");
  }
  rect(0, ground, w, 1, day ? "#4a5272" : "#2a2650");
  rect(0, ground + 4, w, 1, day ? "#1d2133" : "#0b0a1a");
}

export function NightScene(props: { height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const paint = () => draw(c, Math.ceil(c.clientWidth / PX), Math.ceil(props.height / PX));
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [props.height]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0" style={{ height: props.height }}>
      <canvas ref={ref} className="pixelated block h-full w-full" />
    </div>
  );
}

/** The local time, arcade style: a sun by day, a moon by night. */
export function Clock(props: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const day = now.getHours() >= 7 && now.getHours() < 19;
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return (
    <div className={`flex flex-col items-center gap-2 text-center ${props.className ?? ""}`}>
      <span className="text-[32px] leading-none drop-shadow-[2px_2px_0_#000]" aria-hidden>
        {day ? "☀" : "☾"}
      </span>
      <p className="font-pixel text-[16px] tracking-[0.1em] text-white/55">{t("HORA ACTUAL")}</p>
      <p className="font-pixel clock-digits text-[32px] leading-none text-[#e4dcff]">
        {hh}
        <span className="blink">:</span>
        {mm}
      </p>
    </div>
  );
}
