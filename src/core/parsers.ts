import { unzipSync, strFromU8 } from 'fflate';
import airports from './airports.json';
import { Point, Source } from './types';

const AIRPORTS = airports as unknown as Record<string, [number, number, string]>;

function make(lat: unknown, lon: unknown, t0: number, t1: number, acc: number, src: Source): Point | null {
  const a = Number(lat);
  const o = Number(lon);
  if (!Number.isFinite(a) || !Number.isFinite(o) || !Number.isFinite(t0)) return null;
  if ((a === 0 && o === 0) || Math.abs(a) > 90 || Math.abs(o) > 180) return null;
  if (t0 < Date.UTC(1995, 0, 1) || t0 > Date.now() + 2 * 365 * 86400e3) return null;
  return { lat: a, lon: o, t0, t1: Number.isFinite(t1) && t1 >= t0 ? t1 : t0, acc, src };
}

export function parseTime(v: unknown): number {
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  if (typeof v !== 'string' || !v.trim()) return NaN;
  if (/^\d{9,13}$/.test(v)) return parseTime(Number(v));
  // Форматы "2024-05-01 10:00:00 +0000 UTC" (Uber) и "2024:05:01 10:00:00" (EXIF)
  const s = v
    .replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3')
    .replace(/^(\d{4}-\d\d-\d\d) /, '$1T')
    .replace(/ ?\+0000 UTC$| UTC$/, 'Z')
    .replace(/ ([+-]\d\d):?(\d\d)$/, '$1:$2');
  return Date.parse(s);
}

/** "48.1°, 21.2°" или "geo:48.1,21.2" */
function latLng(s: unknown): [number, number] | null {
  if (typeof s !== 'string') return null;
  const m = s.match(/(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function push(out: Point[], p: Point | null) {
  if (p) out.push(p);
}

/** Экспорт Хронологии с телефона (Android: semanticSegments, iPhone: массив). */
function timelineSegments(segments: any[], out: Point[]) {
  for (const s of segments) {
    if (!s) continue;
    const t0 = parseTime(s.startTime);
    const t1 = parseTime(s.endTime);
    const loc = s.visit?.topCandidate?.placeLocation;
    const v = latLng(loc?.latLng ?? loc);
    if (v) push(out, make(v[0], v[1], t0, t1, 60, 'timeline'));
    for (const p of s.timelinePath ?? []) {
      const c = latLng(p.point);
      const t = p.time ? parseTime(p.time) : t0 + Number(p.durationMinutesOffsetFromStartTime) * 60e3;
      if (c) push(out, make(c[0], c[1], t, t, 80, 'timeline'));
    }
    for (const [key, t] of [['start', t0], ['end', t1]] as const) {
      const a = s.activity?.[key];
      const c = latLng(a?.latLng ?? a);
      if (c) push(out, make(c[0], c[1], t, t, 100, 'timeline'));
    }
  }
}

const TIME_KEYS = ['timestamp', 'time', 'taken_at', 'creation_timestamp', 'taken_timestamp', 'startTimestamp', 'date', 'datetime', 'created_at', 'start_time'];

/** Для архивов соцсетей и прочих JSON: ищем пары координат и наследуем время от родителя. */
function deepScan(node: any, inherited: number, out: Point[], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return;
  if (Array.isArray(node)) {
    for (const x of node) deepScan(x, inherited, out, depth + 1);
    return;
  }
  let t = inherited;
  for (const k of TIME_KEYS) {
    const v = parseTime(node[k]);
    if (v > Date.UTC(1995, 0, 1)) { t = v; break; }
  }
  // Instagram: время может лежать в соседнем элементе списка media
  if (!Number.isFinite(t) && Array.isArray(node.media)) t = parseTime(node.media[0]?.creation_timestamp);
  const lat = node.latitude ?? node.lat;
  const lon = node.longitude ?? node.lng ?? node.lon;
  if (lat !== undefined && lon !== undefined) push(out, make(lat, lon, t, t, 100, 'other'));
  for (const v of Object.values(node)) deepScan(v, t, out, depth + 1);
}

export function parseJson(data: any): Point[] {
  const out: Point[] = [];
  if (Array.isArray(data) && data.some((x) => x?.startTime && (x.visit || x.timelinePath || x.activity))) {
    timelineSegments(data, out);
  } else if (data?.semanticSegments) {
    timelineSegments(data.semanticSegments, out);
    for (const r of data.rawSignals ?? []) {
      const p = r.position;
      const c = latLng(p?.LatLng ?? p?.latLng);
      const t = parseTime(p?.timestamp);
      if (c) push(out, make(c[0], c[1], t, t, Number(p.accuracyMeters) || 100, 'timeline'));
    }
  } else if (data?.locations?.[0]?.latitudeE7 !== undefined) {
    for (const l of data.locations) {
      const t = parseTime(l.timestamp ?? l.timestampMs);
      push(out, make(l.latitudeE7 / 1e7, l.longitudeE7 / 1e7, t, t, l.accuracy ?? 100, 'timeline'));
    }
  } else if (data?.timelineObjects) {
    for (const { placeVisit: v } of data.timelineObjects) {
      if (!v?.location) continue;
      push(out, make(v.location.latitudeE7 / 1e7, v.location.longitudeE7 / 1e7,
        parseTime(v.duration?.startTimestamp), parseTime(v.duration?.endTimestamp), 60, 'timeline'));
    }
  } else if (data?.photoTakenTime) {
    // Файл-спутник фото из Google Takeout
    const g = data.geoData?.latitude ? data.geoData : data.geoDataExif;
    const t = parseTime(data.photoTakenTime.timestamp);
    if (g) push(out, make(g.latitude, g.longitude, t, t, 30, 'photo'));
  } else {
    deepScan(data, NaN, out);
  }
  return out;
}

function csvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** CSV с координатами: поездки Uber, выгрузки трекеров и т.п. */
export function parseCsv(text: string): Point[] {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split('\n', 1)[0];
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const [head, ...rows] = csvRows(text, sep);
  if (!head) return [];
  const names = head.map((h) => h.trim().toLowerCase().replace(/[\s()]+/g, '_'));
  const find = (re: RegExp) => names.findIndex((n) => re.test(n));
  const groups = [
    [/^(begintrip|begin_trip|pickup|start)_lat/, /^(begintrip|begin_trip|pickup|start)_(lng|lon)/, /^(begin_trip_time|begin_trip_timestamp|pickup_time|start_time|activity_date)/],
    [/^(dropoff|drop_off|end)_lat/, /^(dropoff|drop_off|end)_(lng|lon)/, /^(dropoff_time|drop_off_time|dropoff_timestamp|end_time)/],
    [/^lat(itude)?$/, /^(lon|lng|long|longitude)$/, /^(time|timestamp|date|datetime|date_time)/],
  ];
  const out: Point[] = [];
  for (const [a, o, t] of groups) {
    const [i, j, k] = [find(a), find(o), find(t)];
    if (i < 0 || j < 0 || k < 0) continue;
    for (const r of rows) {
      const time = parseTime(r[k]);
      const num = (v = '') => (sep === ';' ? v.replace(',', '.') : v);
      push(out, make(num(r[i]), num(r[j]), time, time, 100, 'other'));
    }
  }
  return out;
}

/** Треки Strava и других приложений. */
export function parseGpx(text: string): Point[] {
  const out: Point[] = [];
  const re = /<(trkpt|wpt|rtept)\b([^>]*?)(?<!\/)>([\s\S]*?)<\/\1>/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const lat = m[2].match(/lat=["']([^"']+)/)?.[1];
    const lon = m[2].match(/lon=["']([^"']+)/)?.[1];
    const t = parseTime(m[3].match(/<time>([^<]+)</)?.[1]);
    push(out, make(lat, lon, t, t, 20, 'track'));
  }
  return out;
}

/** Переводит "настенное" время в поясе zone в UTC. */
function zoned(wallUtc: number, zone: string): number {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const offset = (t: number) => {
      const p: Record<string, number> = {};
      for (const x of f.formatToParts(new Date(t))) p[x.type] = Number(x.value);
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
    };
    return wallUtc - offset(wallUtc - offset(wallUtc));
  } catch {
    return wallUtc; // неизвестный пояс
  }
}

/** Календарь: берём только события, где есть поле GEO. */
export function parseIcs(text: string): Point[] {
  const out: Point[] = [];
  for (const ev of text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const geo = ev.match(/^GEO:([-\d.]+);([-\d.]+)/m);
    const time = (key: string) => {
      const m = ev.match(new RegExp(`^${key}([^:\\n]*):(\\d{4})(\\d\\d)(\\d\\d)(?:T(\\d\\d)(\\d\\d)(\\d\\d)(Z?))?`, 'm'));
      if (!m) return NaN;
      const wall = Date.UTC(+m[2], +m[3] - 1, +m[4], +(m[5] ?? 12), +(m[6] ?? 0), +(m[7] ?? 0));
      const zone = m[1].match(/TZID="?([^;:"]+)/)?.[1];
      return !m[8] && zone ? zoned(wall, zone) : wall;
    };
    if (geo) push(out, make(geo[1], geo[2], time('DTSTART'), time('DTEND'), 150, 'calendar'));
  }
  return out;
}

function decodeMail(raw: string): string {
  // quoted-printable и base64: внутри них прячется разметка бронирования
  const unfolded = raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const blocks: string[] = [];
  const re = /Content-Transfer-Encoding:\s*base64[\s\S]*?\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/gi;
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    try { blocks.push(atob(m[1].replace(/\s/g, ''))); } catch { /* повреждённый блок */ }
  }
  return [unfolded, ...blocks].join('\n');
}

/** Письма (mbox/eml): стандартная разметка schema.org для билетов и отелей. */
export function parseMail(raw: string): Point[] {
  const out: Point[] = [];
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  const text = decodeMail(raw);
  const airport = (code: unknown, when: unknown) => {
    const a = AIRPORTS[String(code).toUpperCase()];
    const t = parseTime(when);
    if (a) push(out, make(a[0], a[1], t, t, 500, 'email'));
  };
  const visit = (n: any, depth = 0) => {
    if (!n || typeof n !== 'object' || depth > 8) return;
    const f = n.reservationFor ?? n;
    if (f.departureAirport) airport(f.departureAirport.iataCode, f.departureTime);
    if (f.arrivalAirport) airport(f.arrivalAirport.iataCode, f.arrivalTime);
    if (n.checkinTime || n.checkinDate) {
      const g = f.geo;
      if (g) push(out, make(g.latitude, g.longitude, parseTime(n.checkinTime ?? n.checkinDate),
        parseTime(n.checkoutTime ?? n.checkoutDate), 300, 'email'));
    }
    if (!n.reservationFor) for (const v of Object.values(n)) visit(v, depth + 1);
  };
  for (let m = re.exec(text); m; m = re.exec(text)) {
    try { visit(JSON.parse(m[1].trim())); } catch { /* не JSON */ }
  }
  return out;
}

const SUPPORTED = /\.(json|csv|gpx|ics|mbox|eml)$/i;

export function parseText(name: string, text: string): Point[] {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'json') {
    // Instagram/Facebook кладут перед JSON служебные префиксы
    return parseJson(JSON.parse(text.replace(/^\uFEFF?(window\.[\w.]+\s*=\s*)?/, '')));
  }
  if (ext === 'csv') return parseCsv(text);
  if (ext === 'gpx') return parseGpx(text);
  if (ext === 'ics') return parseIcs(text);
  if (ext === 'mbox' || ext === 'eml') return parseMail(text);
  return [];
}

export interface ImportResult { points: Point[]; files: number; failed: number }

export function parseFile(name: string, bytes: Uint8Array): ImportResult {
  const res: ImportResult = { points: [], files: 0, failed: 0 };
  const one = (n: string, b: Uint8Array) => {
    try {
      for (const p of parseText(n, strFromU8(b))) res.points.push(p);
      res.files++;
    } catch { res.failed++; }
  };
  if (/\.zip$/i.test(name)) {
    const entries = unzipSync(bytes, { filter: (f) => SUPPORTED.test(f.name) && f.originalSize < 80e6 });
    for (const [n, b] of Object.entries(entries)) one(n, b);
  } else if (SUPPORTED.test(name)) one(name, bytes);
  else res.failed++;
  return res;
}
