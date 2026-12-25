import { useEffect, useEffectEvent, useRef } from "react";
import { usePicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";

const side = 1080; // a chat shows a square whole
const edge = 80;

type Props = {
  item: ItemName;
  title: string;
  detail: string;
  /** The finished picture, or null when this browser could not draw it. */
  onDrawn: (picture: Blob | null) => void;
};

/** A picture to send to somebody. It holds the two texts, the drawing, and nothing else. */
export function PictureCard({ item, title, detail, onDrawn }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = usePicture(item, "large");
  const drawn = useEffectEvent(onDrawn);
  useEffect(() => {
    let isOld = false;
    draw(canvas.current!, { source, title, detail }).then(
      (picture) => isOld || drawn(picture),
      () => isOld || drawn(null),
    );
    return () => {
      isOld = true;
    };
  }, [source, title, detail]);
  return (
    <canvas
      ref={canvas}
      data-item={item}
      width={side}
      height={side}
      role="img"
      aria-label={`${title}, ${detail}`}
      className="mx-auto block aspect-square w-full max-w-80 rounded-card bg-tint"
    />
  );
}

async function draw(
  canvas: HTMLCanvasElement,
  { source, title, detail }: { source: string; title: string; detail: string },
) {
  const picture = new Image();
  picture.src = source;
  // The canvas does not wait for a font by itself.
  await Promise.all([picture.decode(), document.fonts.load("850 condensed 100px Archivo")]);
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  const { fontFamily } = getComputedStyle(document.body);
  const color = (name: string) => getComputedStyle(canvas).getPropertyValue(name);

  const light = pen.createRadialGradient(side / 2, 330, 0, side / 2, 330, 860);
  light.addColorStop(0, color("--tint-glow"));
  light.addColorStop(0.62, color("--tint"));
  light.addColorStop(1, color("--tint-deep"));
  pen.fillStyle = light;
  pen.fillRect(0, 0, side, side);

  // The name is as large as its place allows, and the drawing takes the rest.
  const wide = side - 2 * edge;
  let size = 176;
  let lines: string[];
  do {
    size -= 8;
    pen.font = `850 condensed ${size}px ${fontFamily}`;
    lines = inLines(title, (text) => pen.measureText(text).width <= wide);
  } while (size > 64 && lines.length * size > 320);
  const nameTop = side - edge - 84 - lines.length * size;
  const room = Math.min(640, nameTop - 56);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, (side - room) / 2, 36 + (nameTop - 56 - room) / 2, room, room);

  pen.fillStyle = color("--on-tint");
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  lines.forEach((line, index) => pen.fillText(line, side / 2, nameTop + size * (index + 0.8)));
  pen.font = `600 60px ${fontFamily}`;
  pen.fillText(detail, side / 2, side - edge, wide);
  return new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
}

/** Breaks between words, and inside one only when it is too long for a line of its own. */
function inLines(text: string, fits: (text: string) => boolean): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const letter of word) {
      if (line && !fits(line + letter)) {
        lines.push(line);
        line = "";
      }
      line += letter;
    }
  }
  return [...lines, line];
}
