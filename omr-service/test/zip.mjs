// Test helper: builds zip files for fixtures, independent of server.mjs's own zip writer so a
// bug shared by both can't hide.
import { deflateRawSync } from 'node:zlib';

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc(bytes) {
  let c = ~0;
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/**
 * Zips `{ name: string | Buffer }`. Entries are deflated unless `store` is true.
 * Returns the zip and, per entry, the offsets of its local and central headers.
 */
export function makeZip(files, { store = false } = {}) {
  const locals = [];
  const centrals = [];
  const offsets = {};
  let offset = 0;
  const names = Object.keys(files);
  let centralOffset = 0;
  for (const name of names) {
    const data = Buffer.from(files[name]);
    const body = store ? data : deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const fields = (sig, size) => {
      const h = Buffer.alloc(size);
      h.writeUInt32LE(sig, 0);
      return h;
    };
    const local = fields(0x04034b50, 30);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc(data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = fields(0x02014b50, 46);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(crc(data), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    offsets[name] = { local: offset, central: centralOffset };
    locals.push(local, nameBytes, body);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + body.length;
    centralOffset += 46 + nameBytes.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  for (const name of names) offsets[name].central += offset;
  return {
    zip: Buffer.concat([...locals, directory, end]),
    offsets,
    eocd: offset + directory.length,
  };
}

/** Shorthand: just the zip bytes. */
export const zipOf = (files, options) => makeZip(files, options).zip;
