// Kitsu, the placeholder mascot of the "Aleatorio" arcade: an original
// pixel-art fox drawn from the grid below (one character per pixel). It
// blinks, breathes, jumps when a roll starts and cheers at the result. To
// be replaced by commissioned art; the states stay the same.

import { useEffect, useRef, useState } from "react";

const PALETTE: Record<string, string | null> = {
  ".": null,
  k: "#2b1d2e", // outline
  o: "#ff8a3d", // fur
  l: "#ffbe78", // light fur
  w: "#fff6e8", // white
  p: "#ff78aa", // ears, cheeks
  e: "#1a1030", // eyes
  s: "#ffffff", // eye shine
  r: "#e5162a", // scarf (the app's red)
  y: "#ffd23f", // bell
};

const GRID = [
  "....kk............kk.....",
  "...kook..........kook....",
  "...kopok........kopok....",
  "..koppook......kooppok...",
  "..kooooookkkkkkooooook...",
  "..kooooooooooooooooook...",
  ".kooooooooooooooooooook..",
  ".kooooooooooooooooooook..",
  ".koooeeooooooooooeeoook..",
  ".koooseooooooooooseoook..",
  ".koooeeooooooooooeeoook..",
  ".kppooooooowwoooooooppk..",
  "..kooowwwwwwwwwwwwoook...",
  "..koowwwwwwkkwwwwwwook...",
  "...koowwwwwwwwwwwwook....",
  "....kkwwwwwwwwwwwwkk.....",
  "...krrrrrrryrrrrrrk......",
  "..koorrrrrrrrrrrrook.kk..",
  "..kooookwwwwwwkooook.kok.",
  "..kooookwwwwwwkooookkoook",
  ".kloooookwwwwkoooooookool",
  ".kloooookwwwwkooooooooowk",
  ".klooooookkkkoooooooooowk",
  "..kooookoooooookoooooowk.",
  "..koook.koooook.kooookk..",
  "...kkk...kkkkk...kkkk....",
];

/** Closed eyes (blink) or happy "^ ^" eyes. */
function face(kind: "open" | "closed" | "happy"): string[] {
  if (kind === "open") return GRID;
  const g = [...GRID];
  const set = (row: number, col: number, ch: string) => (g[row] = g[row].slice(0, col) + ch + g[row].slice(col + 1));
  for (const l of [5, 17]) {
    // clear the 2×3 eye
    for (const row of [8, 9, 10]) for (const col of [l, l + 1]) set(row, col, "o");
    if (kind === "closed") {
      set(9, l, "k");
      set(9, l + 1, "k");
    } else {
      // an arch: ‾ on top, the ends one row lower
      set(8, l, "k");
      set(8, l + 1, "k");
      set(9, l - 1, "k");
      set(9, l + 2, "k");
    }
  }
  return g;
}

function paint(canvas: HTMLCanvasElement, rows: string[], px: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = PALETTE[ch];
      if (!c) return;
      ctx.fillStyle = c;
      ctx.fillRect(x * px, y * px, px, px);
    }),
  );
}

export type KitsuMood = "idle" | "charge" | "jump" | "cheer";

export function Kitsu(props: { mood: KitsuMood; px?: number; onClick?: () => void; title?: string }) {
  const px = props.px ?? 8;
  const ref = useRef<HTMLCanvasElement>(null);
  const [blink, setBlink] = useState(false);

  // blink every few seconds
  useEffect(() => {
    let t: number;
    const next = () => {
      t = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
        next();
      }, 2200 + Math.random() * 2600);
    };
    next();
    return () => clearTimeout(t);
  }, []);

  const eyes = props.mood === "cheer" ? "happy" : props.mood === "charge" || blink ? "closed" : "open";
  useEffect(() => {
    if (ref.current) paint(ref.current, face(eyes), px);
  }, [eyes, px]);

  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.title}
      className={`kitsu kitsu-${props.mood} relative block cursor-pointer select-none`}
      style={{ width: GRID[0].length * px, height: GRID.length * px }}
    >
      <canvas ref={ref} width={GRID[0].length * px} height={GRID.length * px} className="pixelated" />
    </button>
  );
}
