"use client";
import { useRef, useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import points from "./continents.json";
const rad = Math.PI / 180;
const positions = points.map(([lon, lat]) => [
  lon * rad,
  Math.sin(lat * rad),
  Math.cos(lat * rad),
]);
// Orthographic projection. Each point has a fixed position on the rotating sphere.
export function Globe() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [paused, pause] = useState(false);
  const rotation = useRef(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      pause(
        matchMedia("(prefers-reduced-motion: reduce)").matches ||
          localStorage.getItem("motion") === "off",
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = paused ? "off" : "on";
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    let frame = 0,
      last = 0,
      active = true,
      target = 0,
      shift = 0;
    function draw(now: number) {
      if (!active) return;
      if (!paused) frame = requestAnimationFrame(draw);
      if (last && now - last < 32) return;
      if (last && !paused)
        rotation.current += Math.min(now - last, 60) * 0.000075;
      last = now;
      shift += (target - shift) * 0.075;
      const a = rotation.current - 1 + shift,
        tilt = 0.38,
        ct = Math.cos(tilt),
        st = Math.sin(tilt);
      ctx.clearRect(0, 0, 600, 600);
      ctx.fillStyle = "#fff";
      for (const [lon, y, r] of positions) {
        const x = Math.sin(lon + a) * r,
          z = Math.cos(lon + a) * r;
        const depth = z * ct + y * st;
        if (depth < 0.025) continue;
        ctx.globalAlpha = 0.48 + 0.48 * depth;
        ctx.beginPath();
        ctx.arc(
          300 + 298 * x,
          300 - 298 * (y * ct - z * st),
          1.4 + 2.25 * Math.sqrt(depth),
          0,
          2 * Math.PI,
        );
        ctx.fill();
      }
    }
    function move(ev: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      target = ((ev.clientX - rect.left) / rect.width - 0.5) * 0.5;
    }
    function reset() {
      target = 0;
    }
    const observer = new IntersectionObserver((entries) => {
      active = entries[0].isIntersecting;
      cancelAnimationFrame(frame);
      last = 0;
      if (active) draw(performance.now());
    });
    observer.observe(canvas);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", reset);
    return () => {
      active = false;
      observer.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", reset);
    };
  }, [paused]);
  return (
    <>
      <div className="space" aria-hidden="true">
        <svg viewBox="0 0 660 240" className="orbit">
          <path
            d="M-10 190 Q200 -25 650 115M50 258Q260 25 720 164M45 8Q320 220 690 18"
            fill="none"
            stroke="#fff"
            strokeWidth="1.3"
            opacity=".9"
          />
          <path
            d="M-12 125Q250 290 690 65"
            fill="none"
            stroke="#9d90f4"
            strokeDasharray="5 7"
            strokeWidth="1.4"
          />
        </svg>
        <div className="earth">
          <canvas ref={ref} width={600} height={600} />
        </div>
        <svg viewBox="0 0 660 240" className="orbit front">
          <defs>
            <linearGradient id="arc">
              <stop stopColor="#9674ff" stopOpacity=".1" />
              <stop offset=".36" stopColor="#fcfbff" />
              <stop offset=".75" stopColor="#fff" />
              <stop offset="1" stopColor="#9669f9" />
            </linearGradient>
            <radialGradient id="planet">
              <stop stopColor="#fdf3ff" />
              <stop offset="1" stopColor="#ac87ff" />
            </radialGradient>
          </defs>
          <path
            d="M93 139 C22 251 605 166 607 52"
            fill="none"
            stroke="url(#arc)"
            strokeWidth="2"
          />
          <path
            d="M180 72 Q274 2 417 129 Q577 -28 594 99"
            fill="none"
            stroke="url(#arc)"
            strokeWidth="1.8"
            strokeDasharray="5 5"
          />
          <g fill="url(#planet)">
            <circle cx="136" cy="191" r="7" />
            <circle cx="548" cy="44" r="5" />
            <circle cx="55" cy="67" r="4" />
          </g>
          <path
            fill="white"
            d="M224 28l2 8 8 2-8 2-2 8-2-8-8-2 8-2ZM551 167l3 11 11 3-11 3-3 11-3-11-11-3 11-3ZM113 103l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z"
          />
        </svg>
        {["plum", "coral", "lilac"].map((t) => (
          <div className={"pin " + t} key={t}>
            <div />
          </div>
        ))}
      </div>
      <button
        className="motion"
        title={paused ? "Enable motion" : "Pause motion"}
        aria-label={paused ? "Enable motion" : "Pause motion"}
        onClick={() => {
          localStorage.setItem("motion", paused ? "on" : "off");
          pause(!paused);
        }}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    </>
  );
}
