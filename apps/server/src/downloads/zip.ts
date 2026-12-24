import { crc32 } from "node:zlib";

/** `bytes` is what the part will hold. It is opened only when its turn comes. */
export type Part = { name: string; bytes: number; open: () => Promise<Uint8Array> };

/**
 * Puts files into one ZIP while it leaves, so the memory holds one of them at a time. Nothing is made smaller,
 * because photos and PDFs already are, and so the size is known before the first byte.
 */
export function zip(parts: Part[], at: Date): { bytes: number; stream: ReadableStream<Uint8Array> } {
  const named = parts.map((part) => ({ ...part, name: Buffer.from(part.name) }));
  const bytes = named.reduce((sum, { name, bytes: size }) => sum + 30 + 46 + 2 * name.length + size, 22);
  return { bytes, stream: ReadableStream.from(write(named, at)) };
}

async function* write(
  parts: (Omit<Part, "name"> & { name: Buffer })[],
  at: Date,
): AsyncGenerator<Uint8Array> {
  const list: Buffer[] = [];
  let offset = 0;
  for (const { name, bytes, open } of parts) {
    const content = await open();
    if (content.length !== bytes) throw new Error("A file has another size than we noted");
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0); // needs version 2.0
    about.writeUInt16LE(0x0800, 2); // the name is UTF-8
    about.writeUInt16LE(0, 4); // stored as it is
    about.writeUInt16LE((at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1), 6);
    about.writeUInt16LE(
      ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
      8,
    );
    about.writeUInt32LE(crc32(content), 10);
    about.writeUInt32LE(bytes, 14);
    about.writeUInt32LE(bytes, 18);
    about.writeUInt16LE(name.length, 22);
    yield Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), about, name]);
    if (bytes > 0) yield content;

    const line = Buffer.alloc(46);
    line.write("PK\x01\x02", 0, "latin1");
    line.writeUInt16LE(20, 4);
    about.copy(line, 6);
    line.writeUInt32LE(offset, 42);
    list.push(line, name);
    offset += 30 + name.length + bytes;
  }
  const lines = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(lines.length, 12);
  end.writeUInt32LE(offset, 16);
  yield Buffer.concat([lines, end]);
}
