import { type LogoExtra, type LogoLook, officialLogo } from "@app/contract";
import { useId } from "react";
import { logoColors } from "./logo/colors.ts";
import { extras } from "./logo/extras.tsx";
import { faces } from "./logo/faces.tsx";
import { RoofShape, roofs } from "./logo/roofs.tsx";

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

export function Logo({ look: wanted = officialLogo, extra, label, className = "size-12" }: Props) {
  const id = useId();
  // A page that was open while the app got a new roof does not have its drawing yet.
  const isKnown = wanted.color in logoColors && wanted.face in faces && wanted.roof in roofs;
  const look = isKnown ? wanted : officialLogo;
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
