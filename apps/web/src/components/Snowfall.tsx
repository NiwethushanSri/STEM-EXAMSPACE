"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FLAKE_MAX, FLAKE_MIN, flakeCount, flakeSize, isSnowSeason, snowAllowedOn } from "@/lib/snowfall";

type Flake = {
  x: number;
  y: number;
  size: number;
  speed: number;
  sway: number;
  phase: number;
  angle: number;
  spin: number;
  alpha: number;
  shape: number;
};

/** A side branch on each arm: how far along the arm it starts, and how long it is, as parts of the arm's length. */
type Branch = [at: number, length: number];

/** Crystal patterns. Small flakes use the plain ones, since fine branches blur together at that size. */
const PLAIN: Branch[][] = [[[0.55, 0.36]], [[0.4, 0.3]], [[0.68, 0.3]]];
const DETAILED: Branch[][] = [
  [[0.3, 0.24], [0.52, 0.34], [0.75, 0.22]],
  [[0.36, 0.4], [0.66, 0.28]],
  [[0.24, 0.18], [0.44, 0.26], [0.63, 0.3], [0.82, 0.16]],
  [[0.5, 0.42], [0.78, 0.2]],
];
const SHAPES = [...PLAIN.map((b) => ({ branches: b, line: 8 })), ...DETAILED.map((b) => ({ branches: b, line: 4.5 }))];
const DETAILED_FROM = 13;
const SPRITE = 96;

/** Draws one six-armed ice crystal once, so each frame only has to copy the picture. */
function drawCrystal({ branches, line }: (typeof SHAPES)[number]): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE;
  sprite.height = SPRITE;
  const c = sprite.getContext("2d");
  if (!c) return sprite;
  const arm = SPRITE / 2 - line / 2;
  c.translate(SPRITE / 2, SPRITE / 2);
  // An icy blue that shows on the white pages and on the dark blue bands alike.
  c.strokeStyle = "#8db9e8";
  c.lineWidth = line;
  c.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -arm);
    for (const [at, length] of branches) {
      const dx = Math.sin(Math.PI / 3) * length * arm;
      const dy = Math.cos(Math.PI / 3) * length * arm;
      c.moveTo(-dx, -at * arm - dy);
      c.lineTo(0, -at * arm);
      c.lineTo(dx, -at * arm - dy);
    }
    c.stroke();
    c.rotate(Math.PI / 3);
  }
  return sprite;
}

/**
 * Snow over the whole website until the end of 5 January 2027 (see lib/snowfall.ts). It sits on top of the page but
 * never takes a click or a tap, stays off the marking screens, is left out of printing, and does not run for people
 * whose device asks for less motion.
 */
export function Snowfall() {
  const pathname = usePathname();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const decide = () => setOn(isSnowSeason(new Date()) && snowAllowedOn(pathname) && !reduce.matches);
    decide();
    reduce.addEventListener("change", decide);
    return () => reduce.removeEventListener("change", decide);
  }, [pathname]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!on || !canvas || !ctx) return;

    const sprites = SHAPES.map(drawCrystal);
    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes: Flake[] = [];
    const newFlake = (): Flake => {
      const size = flakeSize(Math.random());
      const near = (size - FLAKE_MIN) / (FLAKE_MAX - FLAKE_MIN);
      const detailed = size >= DETAILED_FROM;
      return {
        x: Math.random() * width,
        y: -size,
        size,
        // Bigger flakes look nearer, so they fall faster.
        speed: 28 + near * 42 + Math.random() * 14,
        sway: 10 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.9,
        alpha: 0.6 + Math.random() * 0.3,
        shape: detailed
          ? PLAIN.length + Math.floor(Math.random() * DETAILED.length)
          : Math.floor(Math.random() * PLAIN.length),
      };
    };
    const resize = () => {
      const before = { width, height };
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const count = flakeCount(width, height);
      // Turning a phone or resizing the window spreads the same flakes over the new shape, so none are left off screen.
      flakes = flakes
        .slice(0, count)
        .map((f) => ({ ...f, x: (f.x / (before.width || 1)) * width, y: (f.y / (before.height || 1)) * height }));
      while (flakes.length < count) flakes.push({ ...newFlake(), y: Math.random() * height });
    };
    resize();
    window.addEventListener("resize", resize);

    let frame = 0;
    let last = performance.now();
    const draw = (t: number) => {
      // A long gap means the tab was hidden; don't let the flakes jump.
      const dt = Math.max(0, Math.min((t - last) / 1000, 0.05));
      last = t;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const f of flakes) {
        f.y += f.speed * dt;
        f.phase += dt * 0.8;
        f.angle += f.spin * dt;
        if (f.y - f.size > height) Object.assign(f, newFlake());
        const cos = Math.cos(f.angle) * dpr;
        const sin = Math.sin(f.angle) * dpr;
        ctx.setTransform(cos, sin, -sin, cos, (f.x + Math.sin(f.phase) * f.sway) * dpr, f.y * dpr);
        ctx.globalAlpha = f.alpha;
        ctx.drawImage(sprites[f.shape], -f.size / 2, -f.size / 2, f.size, f.size);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [on]);

  if (!on) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="snowfall"
      className="pointer-events-none fixed inset-0 z-[9999] h-full w-full print:hidden"
    />
  );
}
