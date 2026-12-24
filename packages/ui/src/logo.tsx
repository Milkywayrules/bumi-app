import { useId } from "react";
import { type LogoColor, logoColors } from "./logo/colors.ts";
import { extras, type LogoExtra } from "./logo/extras.tsx";
import { faces, type LogoFace } from "./logo/faces.tsx";
import { type LogoRoof, RoofShape, roofs } from "./logo/roofs.tsx";

/** What a person chose. In 3D only the color counts. */
export type LogoLook = {
  color: LogoColor;
  face: LogoFace;
  roof: LogoRoof;
  style: "flat" | "3d";
};

/** Outside the app the logo always looks like this. */
export const officialLogo: LogoLook = { color: "forest", face: "happy", roof: "sunda", style: "flat" };

// In the order in which a person sees them.
const namesOf = <Name extends string>(list: Record<Name, unknown>) => Object.keys(list) as Name[];
export const logoColorNames = namesOf(logoColors);
export const logoFaceNames = namesOf(faces);
export const logoRoofNames = namesOf(roofs);
export const logoExtraNames = namesOf(extras);

const pictures = import.meta.glob<string>("./logo/*.webp", { eager: true, query: "?url", import: "default" });

type Props = {
  look?: LogoLook;
  /** For the days around an event. */
  extra?: LogoExtra | undefined;
  /** Leave it out where the name of the app stands next to the logo. */
  label?: string;
  /** Its size, such as "size-12". */
  className?: string;
};

export function Logo({ look = officialLogo, extra, label, className = "size-12" }: Props) {
  const id = useId();
  const { top, bottom, roof, picture } = logoColors[look.color];
  const wall = "#ffffff";
  const isOpen = "isOpen" in roofs[look.roof];
  const naming = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <svg viewBox="0 0 200 200" className={`shrink-0 rounded-[23%] ${className}`} {...naming}>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor={top} />
        <stop offset="1" stopColor={bottom} />
      </linearGradient>
      <path fill={`url(#${id})`} d="M0 0h200v200H0z" />
      {look.style === "3d" ? (
        <image href={pictures[`./logo/roof-${picture}.webp`]} width="200" height="200" />
      ) : (
        <>
          <path
            d={isOpen ? "M100 52 52 106v110h96V106Z" : "M56 100v116h88V100Z"}
            fill={wall}
            stroke={wall}
            strokeWidth={8}
            strokeLinejoin="round"
          />
          <g transform={isOpen ? undefined : "translate(0 14)"}>{faces[look.face]}</g>
          <RoofShape name={look.roof} color={roof} wall={wall} />
        </>
      )}
      {extra && extras[extra]}
    </svg>
  );
}
