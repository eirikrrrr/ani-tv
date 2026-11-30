// Slot-machine text: while spinning every letter keeps rolling through
// random glyphs; when it stops, the letters land one after another, left to
// right, each with a little drop. Used for the arcade's title and for the
// names of the drawn series.

import { useEffect, useRef, useState } from "react";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&?!★♦";
const rnd = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function Reel(props: {
  text: string;
  /** keep rolling (the result is not known yet) */
  spinning?: boolean;
  /** ms before the first letter lands */
  delay?: number;
  /** ms between letters landing */
  stagger?: number;
  /** how many letters to show while spinning without a text */
  length?: number;
  /** real names to roll through instead of random glyphs */
  pool?: string[];
  className?: string;
}) {
  const target = props.text;
  const pool = props.pool?.length ? props.pool : null;
  const pick = () => (pool ? pool[Math.floor(Math.random() * pool.length)] : null);
  const fill = (cur: string | null, i: number) => (cur ? cur[i] ?? " " : rnd());
  const n = props.spinning && !target ? props.length ?? 10 : target.length;
  const [chars, setChars] = useState<string[]>(() => Array.from({ length: n }, (_, i) => (reduced() ? target[i] ?? "" : rnd())));
  const [ticks, setTicks] = useState(0);
  const landed = useRef(0);

  useEffect(() => {
    if (reduced()) {
      setChars([...target]);
      return;
    }
    landed.current = 0;
    const start = performance.now() + (props.delay ?? 0);
    const stagger = props.stagger ?? 45;
    let cur = pick();
    let tick = 0;
    const timer = window.setInterval(() => {
      const now = performance.now();
      // a new real name every third tick (readable, like a slot reel)
      if (++tick % 3 === 0) cur = pick();
      // how many letters have landed by now
      const done = props.spinning ? 0 : Math.max(0, Math.min(n, Math.floor((now - start) / stagger) + 1));
      landed.current = done;
      const len = props.spinning && !target && cur ? cur.length : n;
      setChars(Array.from({ length: len }, (_, i) => (i < done ? target[i] ?? "" : target[i] === " " && !props.spinning ? " " : fill(cur, i))));
      setTicks((x) => x + 1);
      if (!props.spinning && done >= n) window.clearInterval(timer);
    }, 55);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, props.spinning]);

  // letters grouped by word: a long name wraps between words, never inside one
  const words: { start: number; chars: string[] }[] = [];
  chars.forEach((c, i) => {
    if (c === " ") words.push({ start: i + 1, chars: [] });
    else {
      if (words.length === 0) words.push({ start: i, chars: [] });
      words[words.length - 1].chars.push(c);
    }
  });
  return (
    <span className={`reel ${props.className ?? ""}`} aria-label={target}>
      {words.map((w, wi) => (
        <span key={wi}>
          {wi > 0 && " "}
          <span className="whitespace-nowrap">
            {w.chars.map((c, k) => {
              const i = w.start + k;
              return (
                // each letter rolls inside its own window, like a reel
                <span key={i} className="reel-box" aria-hidden>
                  <span key={`${i < landed.current ? "landed" : pool ? c : ticks}`} className={`reel-ch ${i < landed.current ? "reel-landed" : ""}`}>
                    {c}
                  </span>
                </span>
              );
            })}
          </span>
        </span>
      ))}
    </span>
  );
}
