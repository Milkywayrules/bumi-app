import { fileTypes, limits } from "@app/contract";
import { ApiError } from "./api.ts";

const longestSide = 2000; // the small print on a receipt can still be read
type FileType = (typeof fileTypes)[number];
const isKnown = (type: string): type is FileType => fileTypes.some((known) => known === type);

/**
 * Makes a photo small enough for a slow connection. The new picture holds nothing but the picture, so
 * the place and the time stay on the phone. A PDF goes as it is.
 */
export async function shrink(file: File): Promise<{ blob: Blob; name: string; mediaType: FileType }> {
  if (file.type === "application/pdf") return whole(file);
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!picture) return whole(file);
  try {
    const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext("2d");
    if (!pen) return whole(file);
    pen.fillStyle = "white"; // a JPEG has no see-through parts, and they would turn black
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    if (!blob) return whole(file);
    return { blob, name: `${nameOf(file).replace(/\.[^.]*$/, "")}.jpg`, mediaType: "image/jpeg" };
  } finally {
    picture.close();
  }
}

function whole(file: File) {
  if (!isKnown(file.type)) throw new ApiError("wrong_type");
  if (file.size > limits.file.bytes) throw new ApiError("too_large");
  return { blob: file, name: nameOf(file), mediaType: file.type };
}

/** The contract refuses signs that could disguise what a file is. The name is only for the person. */
const nameOf = ({ name }: File) =>
  name
    .replace(/[\p{Cc}\p{Bidi_Control}/\\]/gu, "")
    .slice(-100)
    .trim() || "foto";
