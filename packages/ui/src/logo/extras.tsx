import type { LogoExtra } from "@app/contract";
import type { ReactNode } from "react";
import { Area, Line, Oval } from "./shapes.tsx";

const Burst = ({ x, y, size, color }: { x: number; y: number; size: number; color: string }) => (
  <g transform={`translate(${x} ${y}) scale(${size / 20})`}>
    {[0, 45, 90, 135, 180, 225, 270, 315].map((turn) => (
      <path
        key={turn}
        d="M0-9V-24"
        stroke={color}
        strokeWidth={6.4}
        strokeLinecap="round"
        transform={`rotate(${turn})`}
      />
    ))}
  </g>
);

// For the days around an event, and only for a person who picks one.
export const extras = {
  // Lebaran
  ketupat: (
    <>
      <Line d="M170 0v36M170 76v14M163 75l-5 12M177 75l5 12" color="#9adf5b" width={4.5} />
      <g transform="translate(170 52) rotate(45)">
        <rect x={-17} y={-17} width={34} height={34} rx={5} fill="#9adf5b" stroke="#3f8f2f" strokeWidth={3} />
        <path d="M-17-6h34M-17 6h34M-6-17v34M6-17v34" stroke="#3f8f2f" strokeWidth={4} />
      </g>
    </>
  ),
  // Natal
  tree: (
    <g transform="translate(32 50) scale(.75)">
      <Area d="M168 176h8v20h-8Z" color="#7a4a21" width={2} />
      <Area d="M172 116l18 28h-36ZM172 136l22 34h-44Z" color="#2fa35a" width={7} />
      {/* A dark edge, because the end of a yellow roof is right behind it. */}
      <Area d="M172 98l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z" color="#14532d" width={9} />
      <Area d="M172 98l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z" color="#ffd34d" width={2} />
      <Oval x={164} y={146} rx={4} ry={4} color="#ff5d6c" />
      <Oval x={181} y={158} rx={4} ry={4} color="#ffffff" />
      <Oval x={163} y={168} rx={4} ry={4} color="#ffd34d" />
    </g>
  ),
  // New Year
  fireworks: (
    <>
      <Burst x={168} y={38} size={17} color="#ff8fb8" />
      <Burst x={30} y={42} size={14} color="#8fe3ff" />
      <Burst x={176} y={86} size={9} color="#ffffff" />
    </>
  ),
  // Imlek
  lantern: (
    <>
      <Line d="M170 0v26M164 72v14M170 72v18M176 72v14" color="#ffd34d" width={3.5} />
      <Oval x={170} y={48} rx={22} ry={18} color="#e4252f" />
      <Line d="M170 31v34M159 33q-7 15 0 30M181 33q7 15 0 30" color="#a5121c" width={3} />
      <Area d="M160 27h20v5h-20ZM160 64h20v5h-20Z" color="#ffd34d" width={3} />
    </>
  ),
  // 17 Agustus
  flag: (
    <>
      <Line d="M160 196v-76" color="#f4e3c1" width={6} />
      <Area d="M163 122h30v12h-30Z" color="#e4252f" width={2} />
      <Area d="M163 134h30v12h-30Z" color="#ffffff" width={2} />
    </>
  ),
  // Galungan
  flower: (
    <g transform="translate(152 82) scale(1.1)">
      {[0, 72, 144, 216, 288].map((turn) => (
        <ellipse key={turn} cy={-12} rx={8} ry={12} fill="#ffffff" transform={`rotate(${turn})`} />
      ))}
      <circle r={7} fill="#ffb629" />
    </g>
  ),
} satisfies Record<LogoExtra, ReactNode>;
