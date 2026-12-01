import { open } from "node:fs/promises";

type ReadAt = (offset: number, minimum: number) => Promise<Buffer>;

function incomplete(): never {
  throw new Error("The audio file is incomplete.");
}

// Only read container headers. A large cover image, media box, or chapter
// never needs to be held in memory to check its declared end.
export async function verifyAudioPayload(
  file: string,
  format: "mp3" | "m4b",
  length: number,
  catalogueSeconds: number,
  signal: AbortSignal,
) {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let start = -1;
    let end = -1;
    const readAt: ReadAt = async (offset, minimum) => {
      if (offset < start || offset + minimum > end) {
        signal.throwIfAborted();
        start = offset;
        const { bytesRead } = await handle.read(
          buffer,
          0,
          buffer.length,
          start,
        );
        end = start + bytesRead;
      }
      if (offset + minimum > end) incomplete();
      return buffer.subarray(offset - start, end - start);
    };
    if (format === "m4b") return await checkMp4(readAt, length);
    await checkMp3(readAt, length, catalogueSeconds);
    return undefined;
  } finally {
    await handle.close();
  }
}

async function checkMp4(readAt: ReadAt, length: number) {
  let mediaBytes = 0;
  for (let offset = 0; offset < length; ) {
    let header = await readAt(offset, 8);
    const type = header.toString("ascii", 4, 8);
    let size = header.readUInt32BE();
    let headerSize = 8;
    if (size === 1) {
      headerSize = 16;
      header = await readAt(offset, headerSize);
      size = Number(header.readBigUInt64BE(8));
    } else if (size === 0) {
      size = length - offset;
    }
    if (size < headerSize || size > length - offset) incomplete();
    if (type === "mdat") mediaBytes += size - headerSize;
    offset += size;
  }
  if (!mediaBytes) incomplete();
  return mediaBytes;
}

const mpeg1Bitrates = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const mpeg2Bitrates = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160,
];
const sampleRates = [44100, 48000, 32000];

function mp3Frame(header: number) {
  const version = (header >>> 19) & 3;
  const layer = (header >>> 17) & 3;
  if (header >>> 21 !== 0x7ff || version === 1 || layer !== 1) return undefined;
  const bitrate = (version === 3 ? mpeg1Bitrates : mpeg2Bitrates)[
    (header >>> 12) & 15
  ];
  const baseRate = sampleRates[(header >>> 10) & 3];
  if (!bitrate || !baseRate) return undefined;
  const rate = baseRate / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const padding = (header >>> 9) & 1;
  const samples = version === 3 ? 1152 : 576;
  return {
    size: Math.floor((samples * 125 * bitrate) / rate) + padding,
    seconds: samples / rate,
  };
}

// Xing/Info follows MPEG Layer III side information. VBRI v1 has a fixed
// offset. Their byte counts refer to the MPEG stream, excluding leading ID3.
function indexedLength(frame: Buffer) {
  const header = frame.readUInt32BE();
  const mpeg1 = ((header >>> 19) & 3) === 3;
  const mono = ((header >>> 6) & 3) === 3;
  const sideInfo = mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  const offset = 4 + sideInfo;
  const tag = frame.toString("ascii", offset, offset + 4);
  if (frame.length >= offset + 16 && (tag === "Xing" || tag === "Info")) {
    const flags = frame.readUInt32BE(offset + 4);
    return {
      frames: flags & 1 ? frame.readUInt32BE(offset + 8) : 0,
      bytes: flags & 2 ? frame.readUInt32BE(offset + (flags & 1 ? 12 : 8)) : 0,
    };
  }
  if (
    frame.length >= 54 &&
    frame.toString("ascii", 36, 40) === "VBRI" &&
    frame.readUInt16BE(40) === 1
  ) {
    return { bytes: frame.readUInt32BE(46), frames: frame.readUInt32BE(50) };
  }
  return { bytes: 0, frames: 0 };
}

async function checkMp3(
  readAt: ReadAt,
  length: number,
  catalogueSeconds: number,
) {
  let start = 0;
  let data = await readAt(start, 10);
  while (data.toString("ascii", 0, 3) === "ID3") {
    data = await readAt(start, 10);
    const tagSize = data
      .subarray(6, 10)
      .reduce((n, b) => n * 128 + (b & 127), 0);
    const footer = data[3] === 4 && (data.readUInt8(5) & 16) !== 0;
    start += 10 + tagSize + (footer ? 10 : 0);
    data = await readAt(start, 4);
  }
  const first = mp3Frame(data.readUInt32BE());
  if (!first) return; // Other encodings are handled by the metadata reader.
  const firstFrame = (await readAt(start, first.size)).subarray(0, first.size);
  const expected = indexedLength(firstFrame);
  if (expected.bytes > length - start) incomplete();
  if (expected.bytes === length - start) return; // Exact encoder byte count, no trailing tags.
  let offset = start + first.size;
  let seconds = first.seconds;
  let frames = 1;
  while (offset < length) {
    const remaining = length - offset;
    data = await readAt(offset, Math.min(4, remaining));
    if (remaining < 4) {
      if (data[0] === 0xff) incomplete();
      break;
    }
    const frame = mp3Frame(data.readUInt32BE());
    if (!frame) {
      // The fixed-size ID3v1 footer follows the last audio frame.
      if (remaining === 128 && data.toString("ascii", 0, 3) === "TAG")
        offset += remaining;
      break;
    }
    if (frame.size > remaining) incomplete();
    offset += frame.size;
    seconds += frame.seconds;
    frames++;
  }
  if (frames < expected.frames) incomplete();
  // An unindexed MP3 can end on a whole frame. Catalogue times are often
  // rounded: use them only for a gross shortfall after a complete frame walk.
  if (
    !expected.frames &&
    !expected.bytes &&
    offset === length &&
    catalogueSeconds - seconds > Math.max(5, catalogueSeconds / 4)
  )
    incomplete();
}
