import { crc32 } from "node:zlib";
import { type fileTypes, limits } from "@app/contract";

/** What is left of a file, as pieces of the first one. */
export type Clean = { mediaType: (typeof fileTypes)[number]; parts: Uint8Array[] };
export type Unfit = "wrong_type" | "too_large";

/**
 * Finds out what a file really is, and leaves out everything that is not the picture: where and when a
 * photo was taken, the phone, its preview, comments, and a film or another file behind it. It keeps a
 * list of what may stay, so that a kind of note that we do not know goes too.
 *
 * It never decodes the picture, so nothing here can be tricked into using much memory.
 * A PDF stays as it is.
 */
export function clean(file: Buffer): Clean | Unfit {
  try {
    if (file.subarray(0, 5).equals(Buffer.from("%PDF-")))
      return { mediaType: "application/pdf", parts: [file] };
    if (file.readUInt16BE(0) === 0xffd8) return { mediaType: "image/jpeg", parts: jpeg(file) };
    if (file.subarray(0, 8).equals(pngStart)) return { mediaType: "image/png", parts: png(file) };
    if (textAt(file, 0, 4) === "RIFF" && textAt(file, 8, 12) === "WEBP")
      return { mediaType: "image/webp", parts: webp(file) };
  } catch (error) {
    if (error instanceof TooLarge) return "too_large";
    // A length that leads out of the file.
    if (!(error instanceof Broken || error instanceof RangeError)) throw error;
  }
  return "wrong_type";
}

class Broken extends Error {}
class TooLarge extends Error {}

const pngStart = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textAt = (file: Buffer, from: number, to: number) => file.toString("latin1", from, to);

/** A small file can unpack to a picture that fills the memory of a phone. */
function mustBeSmall(width: number, height: number): void {
  if (width === 0 || height === 0) throw new Broken();
  if (width * height > limits.file.megapixels * 1_000_000) throw new TooLarge();
}

/**
 * A real photo has a few hundred pieces. Millions of empty ones would keep the whole server busy, also when
 * all of them are left out.
 */
function mustBeFew(pieces: number): void {
  if (pieces > 20_000) throw new Broken();
}

/** The part between two places, both inside the file. */
function piece(file: Buffer, from: number, to: number): Buffer {
  if (to < from || to > file.length) throw new Broken();
  return file.subarray(from, to);
}

function jpeg(file: Buffer): Buffer[] {
  const parts = [piece(file, 0, 2)];
  let at = 2;
  let sized = false;
  let scanned = false;
  let turned = false;
  for (let seen = 0; ; seen++) {
    mustBeFew(seen);
    if (file.readUInt8(at) !== 0xff) throw new Broken();
    while (file.readUInt8(at + 1) === 0xff) at++;
    const marker = file.readUInt8(at + 1);
    if (marker === 0xd9) {
      if (!scanned) throw new Broken();
      // Whatever follows is not this picture. Phones put a short film or a second photo there.
      return [...parts, piece(file, at, at + 2)];
    }
    const end = at + 2 + file.readUInt16BE(at + 2);
    const whole = piece(file, at, end);
    const body = piece(file, at + 4, end);
    switch (marker) {
      case 0xc0: // the three kinds that browsers show
      case 0xc1:
      case 0xc2:
        if (sized) throw new Broken();
        sized = true;
        mustBeSmall(body.readUInt16BE(3), body.readUInt16BE(1));
        parts.push(whole);
        break;
      case 0xc4: // tables
      case 0xdb:
      case 0xdd:
        parts.push(whole);
        break;
      case 0xe0:
        // Without the small preview that can follow.
        if (textAt(body, 0, 5) === "JFIF\0" && body.length >= 14)
          parts.push(Buffer.from([0xff, 0xe0, 0, 16]), body.subarray(0, 12), Buffer.from([0, 0]));
        break;
      case 0xe1: {
        const turn = textAt(body, 0, 6) === "Exif\0\0" ? turnOf(body.subarray(6)) : 1;
        if (turn === 1 || turned) break;
        turned = true;
        const note = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), noteOfTurn(turn)]);
        parts.push(Buffer.from([0xff, 0xe1, 0, note.length + 2]), note);
        break;
      }
      case 0xe2: // the colors
        if (textAt(body, 0, 12) === "ICC_PROFILE\0") parts.push(whole);
        break;
      case 0xee: // the colors too, for pictures from some programs
        if (textAt(body, 0, 5) === "Adobe" && body.length >= 12)
          parts.push(Buffer.from([0xff, 0xee, 0, 14]), body.subarray(0, 12));
        break;
      case 0xda: {
        if (!sized) throw new Broken();
        scanned = true;
        const next = endOfScan(file, end);
        parts.push(piece(file, at, next));
        at = next;
        continue;
      }
      default:
        // Notes of a program or a phone may go. Another kind of picture may not lose a piece.
        if (!(marker >= 0xe3 && marker <= 0xef) && marker !== 0xfe) throw new Broken();
    }
    at = end;
  }
}

function endOfScan(file: Buffer, from: number): number {
  for (let at = file.indexOf(0xff, from); at !== -1; at = file.indexOf(0xff, at + 1)) {
    const next = file.readUInt8(at + 1);
    if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return at;
  }
  throw new Broken();
}

// What makes the picture, and how long it is at most, so that nobody hides a text behind a color.
const pngKept: Record<string, number> = {
  IHDR: 13,
  PLTE: 768,
  IDAT: Infinity,
  IEND: 0,
  tRNS: 256,
  gAMA: 4,
  cHRM: 32,
  sRGB: 1,
  iCCP: Infinity,
  cICP: 4,
  sBIT: 4,
  bKGD: 6,
  pHYs: 9,
};
function png(file: Buffer): Buffer[] {
  const parts = [piece(file, 0, 8)];
  let filled = false;
  let at = 8;
  for (let seen = 0; ; seen++) {
    mustBeFew(seen);
    const end = at + 12 + file.readUInt32BE(at);
    const whole = piece(file, at, end);
    const type = textAt(whole, 4, 8);
    const body = whole.subarray(8, -4);
    if (crc32(whole.subarray(4, -4)) !== whole.readUInt32BE(whole.length - 4)) throw new Broken();
    if ((type === "IHDR") !== (at === 8)) throw new Broken();
    if (type === "IHDR") mustBeSmall(body.readUInt32BE(0), body.readUInt32BE(4));
    if (type === "IDAT") filled = true;
    if (body.length <= (pngKept[type] ?? -1)) parts.push(whole);
    else if (type === "eXIf") {
      const turn = turnOf(body);
      if (turn !== 1) parts.push(pngPiece("eXIf", noteOfTurn(turn)));
    }
    // A capital letter says that the picture cannot be shown without it.
    else if (/^[A-Z]/.test(type)) throw new Broken();
    if (type === "IEND") {
      if (!filled) throw new Broken();
      return parts;
    }
    at = end;
  }
}
function pngPiece(type: string, body: Buffer): Buffer {
  const whole = Buffer.alloc(body.length + 12);
  whole.writeUInt32BE(body.length, 0);
  whole.write(type, 4, "latin1");
  body.copy(whole, 8);
  whole.writeUInt32BE(crc32(whole.subarray(4, -4)), whole.length - 4);
  return whole;
}

const webpKept = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ICCP"]);
function webp(file: Buffer): Buffer[] {
  const parts: Buffer[] = [];
  const last = piece(file, 0, 8 + file.readUInt32LE(4)).length;
  let settings: Buffer | undefined;
  let pictures = 0;
  let turn = 1;
  let at = 12;
  for (let seen = 0; at < last; seen++) {
    mustBeFew(seen);
    const size = file.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    const whole = piece(file, at, end);
    const type = textAt(whole, 0, 4);
    let body = whole.subarray(8);
    // Nobody films a receipt, and each picture of a film can hold notes of its own.
    if (type === "ANIM" || type === "ANMF") throw new Broken();
    if (type === "VP8X") {
      if (at !== 12) throw new Broken();
      // A copy, because it changes below. The others would only take memory.
      settings = Buffer.from(whole);
      body = settings.subarray(8);
      mustBeSmall(body.readUIntLE(4, 3) + 1, body.readUIntLE(7, 3) + 1);
    } else if (type === "VP8 ") {
      pictures++;
      if (body.readUIntBE(3, 3) !== 0x9d012a) throw new Broken();
      mustBeSmall(body.readUInt16LE(6) & 0x3fff, body.readUInt16LE(8) & 0x3fff);
    } else if (type === "VP8L") {
      pictures++;
      const sides = body.readUInt32LE(1);
      if (body.readUInt8(0) !== 0x2f) throw new Broken();
      mustBeSmall((sides & 0x3fff) + 1, ((sides >>> 14) & 0x3fff) + 1);
    } else if (type === "EXIF") {
      turn = turnOf(textAt(body, 0, 6) === "Exif\0\0" ? body.subarray(6) : body);
    }
    if (webpKept.has(type)) parts.push(type === "VP8X" ? settings! : whole);
    at = end;
  }
  if (pictures !== 1) throw new Broken();
  if (settings) {
    // What the first byte promises has to be there: 8 is EXIF, 4 is XMP and 2 is a film.
    settings[8] = (settings.readUInt8(8) & ~0b1110) | (turn === 1 ? 0 : 8);
    if (turn !== 1) {
      const note = noteOfTurn(turn);
      const head = Buffer.from("EXIF\0\0\0\0", "latin1");
      head.writeUInt32LE(note.length, 4);
      parts.push(head, note);
    }
  }
  const head = Buffer.from("RIFF\0\0\0\0WEBP", "latin1");
  head.writeUInt32LE(
    parts.reduce((sum, part) => sum + part.length, 4),
    4,
  );
  return [head, ...parts];
}

/** Which way up a photo is, from 1 to 8. Phones do not turn the picture, they only note it. */
function turnOf(note: Buffer): number {
  // No error for a broken note, because a file can hold thousands and each error takes time.
  if (note.length < 10) return 1;
  const little = textAt(note, 0, 2) === "II";
  const short = (at: number) => (little ? note.readUInt16LE(at) : note.readUInt16BE(at));
  const long = (at: number) => (little ? note.readUInt32LE(at) : note.readUInt32BE(at));
  const list = long(4);
  if (list + 2 > note.length) return 1;
  const end = Math.min(list + 2 + short(list) * 12, note.length - 11);
  for (let at = list + 2; at < end; at += 12) {
    if (short(at) !== 0x0112) continue;
    const turn = short(at + 2) === 4 ? long(at + 8) : short(at + 8);
    return turn >= 1 && turn <= 8 ? turn : 1;
  }
  return 1;
}

/** A note in the form of EXIF that says only which way up the photo is. */
function noteOfTurn(turn: number): Buffer {
  const note = Buffer.alloc(26);
  note.write("MM\0*", 0, "latin1");
  note.writeUInt32BE(8, 4); // where the list begins
  note.writeUInt16BE(1, 8); // how many notes it has
  note.writeUInt16BE(0x0112, 10);
  note.writeUInt16BE(3, 12);
  note.writeUInt32BE(1, 14);
  note.writeUInt16BE(turn, 18);
  return note;
}
