import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { parseFile, parseText } from '../src/core/parsers';
import { applyFilter, compact, findCrossings, parseCutoff } from '../src/core/match';
import { open, seal } from '../src/core/payload';
import { Point } from '../src/core/types';

const at = (s: string, lat = 48.72, lon = 21.257, acc = 30): Point =>
  ({ lat, lon, t0: Date.parse(s), t1: Date.parse(s), acc, src: 'photo' });
const levels = (a: Point, b: Point) => findCrossings([a], [b]).map((c) => c.level);

test('timeline Android и iPhone', () => {
  const android = { semanticSegments: [{ startTime: '2024-05-01T10:00:00+02:00', endTime: '2024-05-01T11:00:00+02:00',
    visit: { topCandidate: { placeLocation: { latLng: '48.72°, 21.257°' } } } }] };
  const ios = [{ startTime: '2024-05-01T10:00:00.000+02:00', endTime: '2024-05-01T11:00:00.000+02:00',
    timelinePath: [{ point: 'geo:48.72,21.257', durationMinutesOffsetFromStartTime: '5' }] }];
  assert.equal(parseText('a.json', JSON.stringify(android)).length, 1);
  assert.equal(parseText('b.json', JSON.stringify(ios))[0].t0, Date.parse('2024-05-01T08:05:00Z'));
});

test('Takeout zip, Uber csv, gpx, ics', () => {
  const zip = zipSync({ 'a/photo.jpg.json': strToU8(JSON.stringify({ photoTakenTime: { timestamp: '1714550400' }, geoData: { latitude: 48.7, longitude: 21.2 } })) });
  assert.equal(parseFile('takeout.zip', zip).points[0].src, 'photo');
  assert.equal(parseText('trips.csv', 'Begin Trip Time,Begintrip Lat,Begintrip Lng\n2024-05-01 10:00:00 +0000 UTC,48.7,21.2\n').length, 1);
  assert.equal(parseText('r.gpx', '<trkpt lat="48.7" lon="21.2"><time>2024-05-01T10:00:00Z</time></trkpt>').length, 1);
  assert.equal(parseText('c.ics', 'BEGIN:VEVENT\nDTSTART:20240501T100000Z\nGEO:48.7;21.2\nEND:VEVENT').length, 1);
});

test('Instagram: время наследуется от родителя', () => {
  const j = { media: [{ creation_timestamp: 1714550400, media_metadata: { photo_metadata: { exif_data: [{ latitude: 48.7, longitude: 21.2 }] } } }] };
  assert.equal(parseText('posts.json', JSON.stringify(j)).length, 1);
});

test('бронирование рейса из письма', () => {
  const ld = JSON.stringify({ '@type': 'FlightReservation', reservationFor: {
    departureAirport: { iataCode: 'KSC' }, departureTime: '2024-05-01T10:00:00+02:00',
    arrivalAirport: { iataCode: 'VIE' }, arrivalTime: '2024-05-01T11:00:00+02:00' } });
  assert.equal(parseText('m.eml', `<script type="application/ld+json">${ld}</script>`).length, 2);
});

test('уровни пересечений', () => {
  const a = at('2024-05-01T10:00:00Z');
  assert.deepEqual(levels(a, at('2024-05-01T10:10:00Z')), ['meet', 'place', 'city']);
  assert.deepEqual(levels(a, at('2024-05-01T18:00:00Z')), ['day', 'place', 'city']);
  assert.deepEqual(levels(a, at('2023-01-01T10:00:00Z')), ['place', 'city']);
  assert.deepEqual(levels(a, at('2024-05-01T10:00:00Z', 48.78)), ['city']);
  assert.deepEqual(levels(a, at('2024-05-01T10:00:00Z', 52)), []);
  assert.equal(levels(a, at('2024-05-01T10:00:00Z', 48.72, 21.257, 500))[0], 'day');
});

test('скрытые зоны, дата отсечки, шифрование', () => {
  const p = [at('2024-05-01T10:00:00Z'), at('2025-05-01T10:00:00Z', 50)];
  assert.equal(applyFilter(p, { zones: [{ lat: 48.72, lon: 21.257, radius: 300 }] }).length, 1);
  assert.equal(applyFilter(p, { zones: [], before: Date.parse('2025-01-01') }).length, 1);
  assert.equal(compact([p[0], p[0]]).length, 1);
  const key = new Uint8Array(32).fill(7);
  const msg = seal(p, key, new Uint8Array(24).fill(1));
  assert.equal(open(msg, key).length, 2);
  assert.throws(() => open(msg, new Uint8Array(32)));
});

test('регрессии разбора', () => {
  assert.equal(parseText('a.csv', '\uFEFFlatitude;longitude;time\n48,7;21,2;2024-01-01T10:00:00Z\n')[0].lat, 48.7);
  const gpx = parseText('a.gpx', '<trkpt lat="1" lon="1"/><trkpt lat="48" lon="21"><time>2024-01-01T10:00:00Z</time></trkpt>');
  assert.deepEqual(gpx.map((p) => p.lat), [48]);
  const ics = parseText('a.ics', 'BEGIN:VEVENT\nDTSTART;TZID=Asia/Tokyo:20240101T100000\nGEO:35;139\nEND:VEVENT');
  assert.equal(new Date(ics[0].t0).toISOString(), '2024-01-01T01:00:00.000Z');
  assert.equal(parseText('a.json', '{"timestamp":1714550400,"x":{"time":5,"latitude":48,"longitude":21}}').length, 1);
});

test('сжатие берёт точные координаты и общий интервал', () => {
  const [p] = compact([at('2024-01-01T10:20:00Z', 48.7202, 21.257, 500), at('2024-01-01T10:05:00Z', 48.72, 21.257, 10)]);
  assert.deepEqual([p.lat, p.acc, p.t0, p.t1], [48.72, 10, Date.parse('2024-01-01T10:05:00Z'), Date.parse('2024-01-01T10:20:00Z')]);
});

test('высокие широты и неверная дата', () => {
  const t = '2024-01-01T10:00:00Z';
  assert.equal(levels(at(t, 78.2, 15.0), at('2020-01-01T10:00:00Z', 78.2, 15.6))[0], 'city');
  assert.deepEqual(parseCutoff(''), {});
  assert.equal(parseCutoff('2025-1-31'), null);
  assert.equal(parseCutoff('2025-02-31'), null);
  assert.ok(parseCutoff(' 2025-01-31 ')?.before);
});

test('скорость: соседние районы, по 20 000 точек', () => {
  const gen = (lon: number, year: number) => Array.from({ length: 20000 }, (_, i) => {
    const t = Date.UTC(year, 0, 1) + i * 600e3;
    return { lat: 48.72 + ((i % 100) - 50) * 0.00004, lon: lon + ((i % 77) - 38) * 0.00005, t0: t, t1: t, acc: 30, src: 'photo' as const };
  });
  const start = Date.now();
  findCrossings(gen(21.25, 2020), gen(21.262, 2022));
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} мс`);
});
