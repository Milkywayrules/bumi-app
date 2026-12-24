import type { LogoRoof } from "@app/contract";
import { Area, Line } from "./shapes.tsx";

type Roof = {
  /** Areas that take the color of the roof, each with the roundness of its corners. */
  areas?: readonly [d: string, width: number][];
  lines?: readonly [d: string, width: number][];
  /** Folds and seams, a little darker than the roof. */
  folds?: string;
  /** The gable, in the color of the wall. */
  gable?: string;
  /** Without a flat edge below, the wall itself ends in a point under the roof. */
  isOpen?: true;
};

// Simplified on purpose, so that each one is still itself at the size of an icon.
export const roofs = {
  // West Java, Julang Ngapak. This one is in the official logo.
  sunda: { isOpen: true, lines: [["M118 24 52 102 18 126M82 24l66 78 34 24", 20]] },
  // Our own, with its arms up
  up: { isOpen: true, lines: [["M118 24 54 102 20 74M82 24l64 78 34-28", 20]] },
  // Central Java, Joglo
  joglo: {
    areas: [["M78 38h44l12 34 48 40a7 7 0 0 1-4 12H22a7 7 0 0 1-4-12l48-40Z", 8]],
    folds: "M70 72h60",
  },
  // West Sumatra, Gadang
  gadang: {
    areas: [
      ["M12 58c20 24 46 34 88 34s68-10 88-34c-4 26-18 44-34 56H46C30 102 16 84 12 58Z", 8],
      ["M44 22c12 26 30 38 56 38s44-12 56-38c2 32-10 58-26 72H70C54 80 42 54 44 22Z", 8],
    ],
    folds: "M62 92q38 14 76 0",
  },
  // Papua, Honai
  honai: {
    areas: [["M100 34c-46 0-74 34-82 74-2 9 4 14 12 14h140c8 0 14-5 12-14-8-40-36-74-82-74Z", 6]],
    lines: [["M100 40v-14", 12]],
    folds: "M76.9 58 58 104M92.3 58 86 104M107.7 58 114 104M123.1 58 142 104",
  },
  // North Sumatra, Bolon
  bolon: {
    areas: [["M8 34C40 62 70 70 100 70s60-8 92-36l-26 84c-44 8-88 8-132 0Z", 8]],
    folds: "M44 100q56 10 112 0",
  },
  // South Sumatra, Limas
  limas: {
    areas: [
      ["M78 32h44l8 20H70Z", 8],
      ["M58 66h84l10 18H48Z", 8],
      ["M36 98h128l22 24H14Z", 8],
    ],
  },
  // Jakarta, Kebaya
  betawi: {
    areas: [
      ["M100 34 188 98H12Z", 8],
      [
        "M12 108h22l-11 20ZM34 108h22l-11 20ZM56 108h22l-11 20ZM78 108h22l-11 20ZM100 108h22l-11 20ZM122 108h22l-11 20ZM144 108h22l-11 20ZM166 108h22l-11 20Z",
        3,
      ],
    ],
  },
  // Bali, Bale
  bali: {
    areas: [
      ["M86 50h28l60 62q6 12-8 12H34q-14 0-8-12Z", 8],
      ["M100 12l10 14-6 14h-8l-6-14Z", 5],
    ],
    lines: [["M28 120q-16-2-17-17M172 120q16-2 17-17", 9]],
    folds: "M62 98q38 10 76 0",
  },
  // South Sulawesi, Tongkonan
  tongkonan: {
    areas: [["M15 16C32 64 62 78 100 78s68-14 85-62c4 48-12 86-34 108H49C27 102 11 64 15 16Z", 8]],
    folds: "M100 100v18",
    gable: "M100 94 116 120H84Z",
  },
  // South Kalimantan, Bubungan Tinggi
  banjar: {
    areas: [["M100 26 134 84l54 32a5 5 0 0 1-3 10H15a5 5 0 0 1-3-10l54-32Z", 8]],
    lines: [["M102 28 86 10M98 28l16-18", 8]],
    folds: "M70 90h60",
  },
  // East Kalimantan, Lamin
  lamin: {
    areas: [["M34 56h132l24 62a6 6 0 0 1-6 8H16a6 6 0 0 1-6-8Z", 8]],
    lines: [
      [
        "M36 56c-20-2-24-22-10-28 10-3 15 7 8 12M164 56c20-2 24-22 10-28-10-3-15 7-8 12M100 52V34M100 44c-14 0-18-12-10-18M100 44c14 0 18-12 10-18",
        8,
      ],
    ],
    folds: "M62 74 54 108M100 74v34M138 74l8 34",
  },
  // Sumba, Uma Mbatangu
  sumba: {
    areas: [["M80 20h40l12 62 56 34a5 5 0 0 1-3 10H15a5 5 0 0 1-3-10l56-34Z", 8]],
    lines: [["M82 20V8M118 20V8", 7]],
    folds: "M70 88q30 8 60 0",
  },
  // Maluku, Baileo
  baileo: {
    areas: [
      ["M100 26 158 78H42Z", 8],
      ["M34 90h132l24 28a5 5 0 0 1-4 8H14a5 5 0 0 1-4-8Z", 8],
    ],
  },
} as const satisfies Record<LogoRoof, Roof>;

export function RoofShape({ name, color, wall }: { name: LogoRoof; color: string; wall: string }) {
  const { areas, lines, folds, gable }: Roof = roofs[name];
  return (
    <>
      {areas?.map(([d, width]) => (
        <Area key={d} d={d} color={color} width={width} />
      ))}
      {lines?.map(([d, width]) => (
        <Line key={d} d={d} color={color} width={width} />
      ))}
      {gable && <Area d={gable} color={wall} width={5} />}
      {folds && <Line d={folds} color="#00000022" width={4} />}
    </>
  );
}
