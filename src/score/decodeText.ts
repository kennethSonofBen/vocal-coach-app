/** Decodes bytes as text, honouring a UTF-16 LE/BE or UTF-8 byte-order mark; UTF-8 otherwise. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  // The UTF-8 decoder strips a UTF-8 BOM by default.
  return new TextDecoder('utf-8').decode(bytes);
}
