import { createHash } from 'node:crypto';

// One 1 × 1 black JPEG created for this test. No research media is embedded.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+v//Z', 'base64');

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function sourceRows(points = [[0, 0], null, [0, 0]]) {
  return points.map((raw, index) => {
    const id = String(index + 1);
    return {
      image: { id, labeled: true, balls: [{ track: '1', center: [0, 0], size: [2, 2] }] },
      reference: { id, point: [0, 0] }, raw, full: [30, 0],
    };
  });
}

export function fixtureFile(rows = sourceRows(), { clip = 'TEST-001', split = 'fixture', whiteMedia = false, headerPatch = {} } = {}) {
  const evidence = Buffer.from(JSON.stringify(rows));
  const frame = whiteMedia ? Buffer.concat([jpeg.subarray(0, -12), Buffer.from('AAgBAQAAPwD3+v/Z', 'base64')]) : jpeg;
  const media = Buffer.concat(rows.map(() => frame));
  const roles = Object.fromEntries(['labels', 'reference', 'raw', 'full'].map(name => [name, sha256(name)]));
  roles.media = sha256(media);
  const mapping = { kind: 'jpeg-sequence', width: 1, height: 1, fps: 25, length: rows.length, frameBase: 1, mediaIndexBase: 0 };
  const header = Buffer.from(JSON.stringify({
    clip, split, roles, mapping, evidenceLength: evidence.length, evidenceSha256: sha256(evidence),
    offsets: Array.from({ length: rows.length + 1 }, (_, i) => i * frame.length), ...headerPatch,
  }));
  const prefix = Buffer.alloc(12);
  prefix.write('WXCLIP01');
  prefix.writeUInt32BE(header.length, 8);
  return new Blob([prefix, header, evidence, media]);
}
