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
  className?: string;
}) {
  const target = props.text;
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
    const timer = window.setInterval(() => {
      const now = performance.now();
      // how many letters have landed by now
      const done = props.spinning ? 0 : Math.max(0, Math.min(n, Math.floor((now - start) / stagger) + 1));
      landed.current = done;
      setChars(Array.from({ length: n }, (_, i) => (i < done ? target[i] ?? "" : target[i] === " " && !props.spinning ? " " : rnd())));
      setTicks((x) => x + 1);
      if (!props.spinning && done >= n) window.clearInterval(timer);
    }, 55);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, props.spinning]);

  return (
    <span className={`reel ${props.className ?? ""}`} aria-label={target}>
      {chars.map((c, i) =>
        // a plain space lets long titles wrap between words
        c === " " ? (
          " "
        ) : (
          // each letter rolls inside its own window, like a reel
          <span key={i} className="reel-box" aria-hidden>
            <span key={`${i < landed.current ? "x" : ticks}`} className={`reel-ch ${i < landed.current ? "reel-landed" : ""}`}>
              {c}
            </span>
          </span>
        ),
      )}
    </span>
  );
}
