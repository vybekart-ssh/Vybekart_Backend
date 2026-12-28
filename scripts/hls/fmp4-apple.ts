/**
 * Makes phone-made fragmented MP4 renditions playable on iPhone, without re-encoding.
 * They have no `tfdt` timestamps and use absolute data positions; Apple's player stops after the
 * first fragment. Only `moof` boxes are rewritten. Same rules as the Android app's Fmp4AppleCompat.
 */
import { open } from 'fs/promises';

type Box = { type: string; start: number; header: number; end: number };

function children(buf: Buffer, from: number, to: number): Box[] {
  const out: Box[] = [];
  let pos = from;
  while (pos + 8 <= to) {
    const size = buf.readUInt32BE(pos);
    if (size < 8 || pos + size > to) throw new Error('Broken box inside moof');
    out.push({ type: buf.toString('latin1', pos + 4, pos + 8), start: pos, header: 8, end: pos + size });
    pos += size;
  }
  return out;
}

function box(type: string, ...body: Buffer[]): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.reduce((n, b) => n + b.length, 0), 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, ...body]);
}

/** `moof` is the whole box. Returns it unchanged when it already has timestamps. */
function rewriteMoof(moof: Buffer, moofStart: number, mdat: Box, clock: Map<number, number>): Buffer {
  type Run = { body: Buffer; inMdat: number };
  type Part = Buffer | { head: Buffer[]; runs: Run[] };
  const parts: Part[] = [];

  for (const part of children(moof, 8, moof.length)) {
    if (part.type !== 'traf') {
      parts.push(moof.subarray(part.start, part.end));
      continue;
    }
    const inner = children(moof, part.start + 8, part.end);
    if (inner.some((b) => b.type === 'tfdt')) return moof;
    const tfhdBox = inner.find((b) => b.type === 'tfhd');
    if (!tfhdBox) throw new Error('traf without tfhd');
    const tfhd = moof.subarray(tfhdBox.start + 8, tfhdBox.end);
    const flags = tfhd.readUInt32BE(0) & 0xffffff;
    const track = tfhd.readUInt32BE(4);
    let pos = 8;
    let base = moofStart;
    if (flags & 0x01) {
      base = Number(tfhd.readBigUInt64BE(pos));
      pos += 8;
    }
    const rest = tfhd.subarray(pos);
    let defaultDuration: number | null = null;
    if (flags & 0x08) defaultDuration = rest.readUInt32BE(flags & 0x02 ? 4 : 0);

    const newTfhd = Buffer.alloc(8);
    newTfhd.writeUInt32BE(((flags & ~0x01) | 0x020000) >>> 0, 0);
    newTfhd.writeUInt32BE(track, 4);
    const tfdt = Buffer.alloc(12);
    tfdt.writeUInt32BE(0x01000000, 0); // version 1: 64-bit decode time
    tfdt.writeBigUInt64BE(BigInt(clock.get(track) ?? 0), 4);

    const head = [
      box('tfhd', newTfhd, rest),
      box('tfdt', tfdt),
      ...inner.filter((b) => b.type !== 'tfhd' && b.type !== 'trun').map((b) => moof.subarray(b.start, b.end)),
    ];
    const runs = inner
      .filter((b) => b.type === 'trun')
      .map((b): Run => {
        const body = moof.subarray(b.start + 8, b.end);
        const trunFlags = body.readUInt32BE(0) & 0xffffff;
        const count = body.readUInt32BE(4);
        if (!(trunFlags & 0x01)) throw new Error('trun without a data position');
        const dataOffset = body.readInt32BE(8);
        let at = 12 + (trunFlags & 0x04 ? 4 : 0);
        const perSample = [0x100, 0x200, 0x400, 0x800].filter((bit) => trunFlags & bit).length * 4;
        let ticks = 0;
        for (let i = 0; i < count; i++) {
          if (trunFlags & 0x100) ticks += body.readUInt32BE(at);
          else if (defaultDuration != null) ticks += defaultDuration;
          else throw new Error('Sample durations are missing');
          at += perSample;
        }
        clock.set(track, (clock.get(track) ?? 0) + ticks);
        return { body, inMdat: base + dataOffset - (mdat.start + mdat.header) };
      });
    parts.push({ head, runs });
  }

  const sum = (list: Buffer[]) => list.reduce((n, b) => n + b.length, 0);
  const moofSize = parts.reduce(
    (n, p) => n + (Buffer.isBuffer(p) ? p.length : 8 + sum(p.head) + p.runs.reduce((m, r) => m + 8 + r.body.length, 0)),
    8,
  );
  return box(
    'moof',
    ...parts.map((p) => {
      if (Buffer.isBuffer(p)) return p;
      const truns = p.runs.map((r) => {
        const body = Buffer.from(r.body);
        body.writeInt32BE(moofSize + mdat.header + r.inMdat, 8);
        return box('trun', body);
      });
      return box('traf', ...p.head, ...truns);
    }),
  );
}

/** Writes the fixed copy of [source] to [target]. Returns where each top-level box moved (old → new). */
export async function makeAppleCompatible(source: string, target: string): Promise<Map<number, number>> {
  const input = await open(source, 'r');
  const output = await open(target, 'w');
  try {
    const length = (await input.stat()).size;
    const read = async (position: number, size: number) => {
      const buf = Buffer.alloc(size);
      const { bytesRead } = await input.read(buf, 0, size, position);
      if (bytesRead !== size) throw new Error('Unexpected end of file');
      return buf;
    };
    const readBox = async (start: number): Promise<Box> => {
      const head = await read(start, 8);
      let size = head.readUInt32BE(0);
      let header = 8;
      if (size === 1) {
        size = Number((await read(start + 8, 8)).readBigUInt64BE(0));
        header = 16;
      }
      if (size < header || start + size > length) throw new Error(`Broken box at ${start}`);
      return { type: head.toString('latin1', 4, 8), start, header, end: start + size };
    };

    const moved = new Map<number, number>();
    const clock = new Map<number, number>();
    let position = 0;
    let written = 0;
    while (position < length) {
      const top = await readBox(position);
      moved.set(position, written);
      if (top.type === 'moof') {
        const mdat = await readBox(top.end);
        if (mdat.type !== 'mdat') throw new Error(`moof without mdat at ${top.start}`);
        const fixed = rewriteMoof(await read(top.start, top.end - top.start), top.start, mdat, clock);
        await output.write(fixed);
        written += fixed.length;
      } else {
        for (let at = top.start; at < top.end; ) {
          const chunk = await read(at, Math.min(4 * 1024 * 1024, top.end - at));
          await output.write(chunk);
          at += chunk.length;
          written += chunk.length;
        }
      }
      position = top.end;
    }
    moved.set(length, written);
    return moved;
  } finally {
    await input.close();
    await output.close();
  }
}

/** Same segments and durations, pointing at the new positions in [newName]. */
export function moveByteRanges(playlist: string, moved: Map<number, number>, oldName: string, newName: string): string {
  return playlist
    .split('\n')
    .map((line) => {
      const range = line.match(/^#EXT-X-BYTERANGE:(\d+)@(\d+)/);
      if (range) {
        const length = Number(range[1]);
        const offset = Number(range[2]);
        const start = moved.get(offset);
        const end = moved.get(offset + length);
        if (start == null || end == null) throw new Error('Playlist does not line up with the video file');
        return `#EXT-X-BYTERANGE:${end - start}@${start}`;
      }
      return line === oldName ? newName : line.replace(`URI="${oldName}"`, `URI="${newName}"`);
    })
    .join('\n');
}
