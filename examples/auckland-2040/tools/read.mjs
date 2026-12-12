import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import fs from 'node:fs';
import zlib from 'node:zlib';
export function read(x, y) {
  let b = fs.readFileSync('data/' + x + '-' + y + '.pbf');
  return new VectorTile(new Pbf(b[0] == 31 ? zlib.gunzipSync(b) : b)).layers;
}
