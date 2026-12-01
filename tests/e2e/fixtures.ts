/**
 * Synthetic, header-only "ROM" files for library tests. They contain no code
 * (ARM9/ARM7 sections are zero-filled) and are generated at test time.
 */
export function syntheticNds(title: string, gameCode = "ZTST", size = 256 * 1024, seed = 1): Buffer {
  const b = Buffer.alloc(size);
  b.write(title.slice(0, 12), 0x00, "ascii");
  b.write(gameCode, 0x0c, "ascii");
  b.writeUInt8(0, 0x12); // unit code: NDS
  b.writeUInt32LE(0x4000, 0x20); // ARM9 offset
  b.writeUInt32LE(0x1000, 0x2c); // ARM9 size
  b.writeUInt32LE(0x8000, 0x30); // ARM7 offset
  b.writeUInt32LE(0x1000, 0x3c); // ARM7 size
  // Make the content unique per seed so the SHA-256 identity differs.
  for (let i = 0x10000; i < 0x10100; i++) b[i] = (i * seed) & 0xff;
  let crc = 0xffff;
  for (let i = 0; i < 0x15e; i++) {
    crc ^= b[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xa001 : 0);
  }
  b.writeUInt16LE(crc, 0x15e);
  return b;
}
