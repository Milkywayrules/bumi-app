import type { LogoFace } from "@app/contract";
import type { ReactNode } from "react";
import { Area, Line, Oval } from "./shapes.tsx";

const ink = "#1a1f4b";
const tongue = "#ff5d8f";

const Eye = ({ x }: { x: number }) => (
  <>
    <Oval x={x} y={126} rx={8.5} ry={11} color={ink} />
    <Oval x={x + 3} y={122} rx={3} ry={3} color="#ffffff" />
  </>
);
const eyes = (
  <>
    <Eye x={77} />
    <Eye x={123} />
  </>
);
const Cheeks = ({ y = 145 }) => (
  <>
    <Oval x={63} y={y} rx={8} ry={6.4} color="#ffb0c6" />
    <Oval x={137} y={y} rx={8} ry={6.4} color="#ffb0c6" />
  </>
);
const Laugh = ({ y = 142, half = 14 }) => (
  <>
    <Area d={`M${100 - half} ${y}h${2 * half}a${half} ${half} 0 0 1-${2 * half} 0Z`} color={ink} width={5} />
    <Area
      d={`M${100 - half * 0.55} ${y + half * 0.72}a${half * 0.62} ${half * 0.45} 0 0 1 ${half * 1.1} 0 ${half * 0.9} ${half * 0.9} 0 0 1-${half * 1.1} 0Z`}
      color={tongue}
    />
  </>
);
const Smile = ({ y = 142, half = 12 }) => (
  <Line d={`M${100 - half} ${y}q${half} ${half * 1.05} ${2 * half} 0`} color={ink} width={6.5} />
);
const heart = "c-16-10-14-22-6-22 4 0 6 4 6 5 0-1 2-5 6-5 8 0 10 12-6 22Z";

export const faces = {
  happy: (
    <>
      {eyes}
      <Cheeks />
      <Laugh />
    </>
  ),
  calm: (
    <>
      {eyes}
      <Cheeks />
      <Smile />
    </>
  ),
  wink: (
    <>
      <Eye x={77} />
      <Line d="M112 129q11-11 22 0" color={ink} width={6.5} />
      <Cheeks />
      <Laugh />
    </>
  ),
  joy: (
    <>
      <Line d="M67 129q10-13 20 0M113 129q10-13 20 0" color={ink} width={6.5} />
      <Cheeks y={144} />
      <Laugh y={140} half={17} />
    </>
  ),
  love: (
    <>
      <Area d={`M77 141${heart}M123 141${heart}`} color="#e8245f" />
      <Cheeks y={151} />
      <Smile y={149} half={11} />
    </>
  ),
  cool: (
    <>
      <Area
        d="M62 119h32v9a14 14 0 0 1-28 2ZM106 119h32l-4 11a14 14 0 0 1-28-2ZM92 119h16"
        color={ink}
        width={5}
      />
      <Line d="M68 122h8M112 122h8" color="#ffffff" width={3} />
      <Line d="M90 149q12 9 20-3" color={ink} width={6.5} />
    </>
  ),
  cheeky: (
    <>
      {eyes}
      <Cheeks />
      <Smile y={140} half={13} />
      <Area d="M100 146h13v8a6.5 6.5 0 0 1-13 0Z" color={tongue} />
    </>
  ),
  asleep: (
    <>
      <Line d="M68 124q10 10 20 0M112 124q10 10 20 0" color={ink} width={6.5} />
      <Cheeks y={142} />
      <Smile y={143} half={8} />
    </>
  ),
} satisfies Record<LogoFace, ReactNode>;
