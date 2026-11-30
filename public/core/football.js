import { canonicalize } from './canonical.js';

// WXCLIP01 = magic (8) | UTF-8 header length (4, big-endian) | header JSON
//          | normalized source-frame JSON | original MP4 or concatenated JPEGs.
// Only the five original source digests, whole-file digest, IDs and mapping travel in a finding.
const roleNames = ['labels', 'reference', 'raw', 'full', 'media'];
const digestPattern = /^[0-9a-f]{64}$/;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const textDecoder = new TextDecoder('utf-8', { fatal: true });
const authentic = new WeakSet();
const verifiedFiles = new WeakMap();
const chunkSize = 4 * 1024 * 1024;

function check(test, message) {
  if (!test) throw new Error(message);
}

function freezeDeep(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
}

function hex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function nativeHash(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

// SHA-256 (FIPS 180-4). SubtleCrypto accepts complete buffers only. For large
// licensed clips this version hashes contiguous blocks and retains under one
// block between reads. Byte-exact outputs are tested against Node/OpenSSL and
// against original file digests from Python hashlib.
const shaConstants = Uint32Array.of(
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
);

function rotate(word, n) { return (word >>> n) | (word << (32 - n)); }

class StreamingSha256 {
  constructor() {
    this.state = Uint32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19);
    this.words = new Uint32Array(64);
    this.tail = new Uint8Array(64);
    this.tailSize = 0;
    this.length = 0;
  }
  block(bytes, offset) {
    const words = this.words;
    for (let i = 0; i < 16; i++, offset += 4) {
      words[i] = (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + s0 + words[i - 7] + s1;
    }
    const state = this.state;
    let a = state[0], b = state[1], c = state[2], d = state[3], e = state[4], f = state[5], g = state[6], h = state[7];
    for (let i = 0; i < 64; i++) {
      const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choice = (e & f) ^ (~e & g);
      const t1 = (h + s1 + choice + shaConstants[i] + words[i]) | 0;
      const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + s0 + majority) | 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
  }
  update(bytes) {
    this.length += bytes.length;
    let i = 0;
    if (this.tailSize) {
      const fill = Math.min(64 - this.tailSize, bytes.length);
      this.tail.set(bytes.subarray(0, fill), this.tailSize);
      this.tailSize += fill;
      if (this.tailSize === 64) { this.block(this.tail, 0); this.tailSize = 0; }
      i = fill;
    }
    for (; i + 64 <= bytes.length; i += 64) this.block(bytes, i);
    if (i < bytes.length) {
      this.tail.set(bytes.subarray(i));
      this.tailSize = bytes.length - i;
    }
  }
  finish() {
    const padSize = this.tailSize < 56 ? 64 - this.tailSize : 128 - this.tailSize;
    const pad = new Uint8Array(padSize);
    pad[0] = 0x80;
    new DataView(pad.buffer).setBigUint64(pad.length - 8, BigInt(this.length) * 8n);
    this.update(pad);
    const output = new DataView(new ArrayBuffer(32));
    this.state.forEach((word, i) => output.setUint32(i * 4, word));
    return hex(new Uint8Array(output.buffer));
  }
}

function exactKeys(obj, keys) {
  return !!obj && typeof obj === 'object' && !Array.isArray(obj)
    && Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
}

function validateHeader(h, totalBytes) {
  check(typeof h.clip === 'string' && idPattern.test(h.clip) && typeof h.split === 'string' && idPattern.test(h.split), 'Invalid public clip or split ID.');
  check(exactKeys(h.roles, roleNames), 'Missing or unsupported source role. Need media, labels, reference, raw and full.');
  for (const name of roleNames) {
    check(typeof h.roles[name] === 'string' && digestPattern.test(h.roles[name]), 'Invalid ' + name + ' source digest.');
  }
  const m = h.mapping;
  check(exactKeys(m, ['kind', 'width', 'height', 'fps', 'length', 'frameBase', 'mediaIndexBase']), 'Incomplete frame mapping.');
  check(['mp4', 'jpeg-sequence'].includes(m.kind) && m.frameBase === 1 && m.mediaIndexBase === 0, 'Unsupported media or frame mapping.');
  check([m.width, m.height, m.length].every(n => Number.isSafeInteger(n) && n > 0)
    && Number.isFinite(m.fps) && m.fps > 0, 'Invalid source dimensions, frame count or frame rate.');
  check(Number.isSafeInteger(h.evidenceLength) && h.evidenceLength > 0 && h.evidenceLength <= 128 * 1024 * 1024
    && h.evidenceLength < totalBytes && digestPattern.test(h.evidenceSha256), 'Invalid normalized evidence length or digest.');
  const mediaBytes = totalBytes - h.evidenceLength;
  if (m.kind === 'jpeg-sequence') {
    check(Array.isArray(h.offsets) && h.offsets.length === m.length + 1 && h.offsets[0] === 0
      && h.offsets.at(-1) === mediaBytes && h.offsets.every((v, i, a) => Number.isSafeInteger(v) && (!i || v > a[i - 1])),
    'JPEG frame offsets do not match media bytes.');
  } else {
    check(h.offsets === undefined, 'MP4 frame mapping cannot have JPEG offsets.');
  }
}

function point(value) {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
}

function validateFrames(frames, length) {
  check(Array.isArray(frames) && frames.length === length, 'Normalized evidence and media frame counts differ.');
  const imageIds = new Set();
  for (const row of frames) {
    check(row && typeof row === 'object' && Object.hasOwn(row, 'image') && Object.hasOwn(row, 'reference'), 'Incomplete normalized source frame.');
    const { image, reference } = row;
    if (image !== null) {
      check(image && typeof image.id === 'string' && image.id.length > 0 && !imageIds.has(image.id)
        && typeof image.labeled === 'boolean' && Array.isArray(image.balls), 'Invalid or duplicate original image ID / annotation state.');
      imageIds.add(image.id);
      for (const ball of image.balls) {
        check(ball && (ball.track === null || typeof ball.track === 'string')
          && (ball.center === null || point(ball.center)) && (ball.size === null || point(ball.size)), 'Invalid original ball annotation.');
      }
    }
    check(reference === null || (reference && typeof reference.id === 'string' && reference.id.length > 0
      && (reference.point === null || point(reference.point))), 'Invalid canonical reference.');
    for (const name of ['raw', 'full']) {
      if (Object.hasOwn(row, name)) check(row[name] === null || point(row[name]), 'Invalid ' + name + ' coordinate pair.');
    }
  }
}

function checkJpeg(bytes, width, height) {
  check(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9, 'Incomplete JPEG media frame.');
  for (let i = 2; i + 4 < bytes.length;) {
    check(bytes[i] === 0xff, 'Invalid JPEG media marker.');
    while (i < bytes.length && bytes[i] === 0xff) i++;
    const marker = bytes[i];
    const size = (bytes[i + 1] << 8) | bytes[i + 2];
    check(size >= 2 && i + size + 1 <= bytes.length, 'Invalid JPEG media segment.');
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const actualHeight = (bytes[i + 4] << 8) | bytes[i + 5];
      const actualWidth = (bytes[i + 6] << 8) | bytes[i + 7];
      check(actualWidth === width && actualHeight === height, 'JPEG dimensions differ from frame mapping.');
      return;
    }
    if (marker === 0xda) break;
    i += 1 + size;
  }
  throw new Error('JPEG source frame has no dimensions.');
}

// Read JPEG batches along frame boundaries so every selected frame is checked.
// MP4 fixed-timestamp validation is performed from decoded source by the preparer.
async function digestPayload(file, prefix, evidence, header, mediaStart) {
  const kind = header.mapping.kind;
  const offsets = header.offsets;
  const total = new StreamingSha256(), media = new StreamingSha256();
  total.update(prefix);
  total.update(evidence);
  let start = 0, firstFrame = 0;
  const size = file.size - mediaStart;
  while (start < size) {
    let end = Math.min(start + chunkSize, size), endFrame = firstFrame;
    if (kind === 'jpeg-sequence') {
      endFrame++;
      while (endFrame < header.mapping.length && offsets[endFrame + 1] - start <= chunkSize) endFrame++;
      end = offsets[endFrame];
    }
    const bytes = new Uint8Array(await file.slice(mediaStart + start, mediaStart + end).arrayBuffer());
    if (kind === 'jpeg-sequence') {
      for (let f = firstFrame; f < endFrame; f++) {
        checkJpeg(bytes.subarray(offsets[f] - start, offsets[f + 1] - start), header.mapping.width, header.mapping.height);
      }
    } else if (start === 0) {
      check(bytes.length >= 12 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp', 'Expected an original MP4 media payload.');
    }
    total.update(bytes);
    media.update(bytes);
    start = end;
    firstFrame = endFrame;
  }
  check(media.finish() === header.roles.media, 'Media digest mismatch. Select the registered local file.');
  return total.finish();
}

function checkBinding(current, expected) {
  if (expected !== null && expected !== undefined) {
    check(canonicalize(current) === canonicalize(expected), 'Local clip does not match the registered binding, role digests or frame mapping.');
  }
}

async function readFile(file) {
  check(file instanceof Blob && file.size >= 13, 'Select a complete local .wxclip file.');
  const start = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  check(String.fromCharCode(...start.subarray(0, 8)) === 'WXCLIP01', 'Unknown .wxclip format. Prepare the required local source roles first.');
  const headerLength = new DataView(start.buffer).getUint32(8);
  const headerEnd = 12 + headerLength;
  check(headerLength > 0 && headerLength <= 16 * 1024 * 1024 && headerEnd < file.size, 'Incomplete or oversized .wxclip header.');
  const prefix = new Uint8Array(await file.slice(0, headerEnd).arrayBuffer());
  let header;
  try { header = JSON.parse(textDecoder.decode(prefix.subarray(12))); }
  catch { throw new Error('Invalid .wxclip header JSON.'); }
  check(header && typeof header === 'object', 'Invalid .wxclip header.');
  validateHeader(header, file.size - headerEnd);
  const { mapping, roles } = header;
  const mediaStart = headerEnd + header.evidenceLength;
  const evidence = new Uint8Array(await file.slice(headerEnd, mediaStart).arrayBuffer());
  check(await nativeHash(evidence) === header.evidenceSha256, 'Normalized source evidence digest mismatch.');
  let frames;
  try { frames = JSON.parse(textDecoder.decode(evidence)); }
  catch { throw new Error('Invalid normalized source evidence JSON.'); }
  validateFrames(frames, mapping.length);
  const digest = await digestPayload(file, prefix, evidence, header, mediaStart);
  const binding = freezeDeep({ clip: header.clip, split: header.split, roles, mapping, digest });
  const data = freezeDeep({ frames });
  const blob = file.slice(mediaStart, file.size, mapping.kind === 'mp4' ? 'video/mp4' : 'application/octet-stream');
  const media = { kind: mapping.kind, blob, width: mapping.width, height: mapping.height, fps: mapping.fps, length: mapping.length };
  if (mapping.kind === 'jpeg-sequence') {
    const offsets = header.offsets;
    media.frameBlob = frame => {
      check(Number.isSafeInteger(frame) && frame >= 1 && frame <= mapping.length, 'Frame outside the one-based source range.');
      return blob.slice(offsets[frame - 1], offsets[frame], 'image/jpeg');
    };
  }
  const opened = Object.freeze({ binding, data, media: Object.freeze(media) });
  authentic.add(opened);
  return opened;
}

export async function openClip(file, expectedBinding = null) {
  check(file instanceof Blob, 'Select a complete local .wxclip file.');
  let pending = verifiedFiles.get(file);
  if (!pending) {
    pending = readFile(file).catch(error => { verifiedFiles.delete(file); throw error; });
    verifiedFiles.set(file, pending);
  }
  const opened = await pending;
  checkBinding(opened.binding, expectedBinding);
  return opened;
}

export function isOpenedClip(opened) { return authentic.has(opened); }

export { validateRule, scorePaper, scoreClip } from './wx0015-natural-gaps-v1.js';
