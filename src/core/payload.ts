import nacl from 'tweetnacl';
import { decodeBase64, encodeBase64 } from 'tweetnacl-util';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { Point, Source } from './types';

const SOURCES: Source[] = ['timeline', 'photo', 'email', 'calendar', 'track', 'other'];

/** Сжимает и шифрует точки. nonce: 24 случайных байта. */
export function seal(points: Point[], key: Uint8Array, nonce: Uint8Array): string {
  const rows = points.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5), p.t0, p.t1, p.acc, SOURCES.indexOf(p.src)]);
  const box = nacl.secretbox(deflateSync(strToU8(JSON.stringify(rows))), nonce, key);
  const all = new Uint8Array(nonce.length + box.length);
  all.set(nonce);
  all.set(box, nonce.length);
  return encodeBase64(all);
}

export function open(message: string, key: Uint8Array): Point[] {
  const all = decodeBase64(message);
  const plain = nacl.secretbox.open(all.subarray(24), all.subarray(0, 24), key);
  if (!plain) throw new Error('Не удалось расшифровать данные');
  return (JSON.parse(strFromU8(inflateSync(plain))) as number[][]).map(([lat, lon, t0, t1, acc, s]) => ({
    lat, lon, t0, t1, acc, src: SOURCES[s] ?? 'other',
  }));
}
