import { dayOf, distanceM } from './geo';
import { Crossing, Level, Point } from './types';

const DAY = 86400e3;
export const RANK: Record<Level, number> = { meet: 0, day: 1, place: 2, city: 3 };

/** Убирает почти одинаковые точки: ячейка ~50 м и 30 минут. */
export function compact(points: Point[]): Point[] {
  const seen = new Map<string, Point>();
  for (const p of points) {
    const k = `${Math.round(p.lat * 2000)}:${Math.round(p.lon * 2000)}:${Math.floor(p.t0 / 1800e3)}`;
    const old = seen.get(k);
    if (!old) seen.set(k, { ...p });
    else {
      const t0 = Math.min(old.t0, p.t0);
      const t1 = Math.max(old.t1, p.t1);
      if (p.acc < old.acc) Object.assign(old, p);
      old.t0 = t0;
      old.t1 = t1;
    }
  }
  return [...seen.values()].sort((a, b) => a.t0 - b.t0);
}

export interface Settings {
  before: string;
  /** null: пользователь ещё не выбирал, скрываем самое частое место */
  zones: { lat: number; lon: number }[] | null;
}

/** null: дата введена неверно, и обмен нужно запретить. */
export function parseCutoff(text: string): { before?: number } | null {
  const t = text.trim();
  if (!t) return {};
  const ms = /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t) : NaN;
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(t) ? { before: ms } : null;
}

export interface Filter { before?: number; zones: { lat: number; lon: number; radius: number }[] }

export const applyFilter = (points: Point[], f: Filter) =>
  points.filter((p) => (!f.before || p.t1 < f.before) && !f.zones.some((z) => distanceM(p.lat, p.lon, z.lat, z.lon) <= z.radius));

/** Самые частые места (дом, учёба, работа), чтобы их можно было скрыть перед обменом. */
export function frequentPlaces(points: Point[], n = 5) {
  const cells = new Map<string, { lat: number; lon: number; days: Set<number> }>();
  for (const p of points) {
    const k = `${Math.round(p.lat * 300)}:${Math.round(p.lon * 200)}`;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { lat: p.lat, lon: p.lon, days: new Set() }));
    c.days.add(dayOf(p.t0, p.lon));
  }
  return [...cells.values()].sort((a, b) => b.days.size - a.days.size).slice(0, n)
    .map((c) => ({ lat: c.lat, lon: c.lon, days: c.days.size }));
}

function grid(points: Point[], size: number) {
  const g = new Map<string, Point[]>();
  for (const p of [...points].sort((a, b) => a.t0 - b.t0)) {
    const k = `${Math.floor(p.lat / size)}:${Math.floor(p.lon / size)}`;
    const list = g.get(k);
    if (list) list.push(p);
    else g.set(k, [p]);
  }
  return g;
}

function neighbours(g: Map<string, Point[]>, p: Point, size: number, radius: number) {
  const a = Math.floor(p.lat / size);
  const o = Math.floor(p.lon / size);
  const width = size * 111320 * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180));
  const span = Math.max(1, Math.ceil(radius / width));
  const out: Point[][] = [];
  for (let i = -1; i <= 1; i++)
    for (let j = -span; j <= span; j++) {
      const l = g.get(`${a + i}:${o + j}`);
      if (l) out.push(l);
    }
  return out;
}

function lowerBound(list: Point[], t: number) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t0 < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function classify(a: Point, b: Point, d: number): Level | null {
  const gap = Math.max(0, a.t0 - b.t1, b.t0 - a.t1);
  const precise = Math.max(a.acc, b.acc) <= 150;
  if (precise && gap <= 30 * 60e3 && d <= 150) return 'meet';
  if (d <= 1000 && (gap === 0 || Math.abs(dayOf(a.t0, a.lon) - dayOf(b.t0, b.lon)) === 0)) return 'day';
  return null;
}

export function findCrossings(mine: Point[], theirs: Point[]): Crossing[] {
  const best = new Map<string, Crossing>();
  const add = (key: string, c: Crossing) => {
    const old = best.get(key);
    if (!old || RANK[c.level] < RANK[old.level] || (c.level === old.level && c.distance < old.distance)) best.set(key, c);
  };
  const cross = (level: Level, a: Point, b: Point, distance: number): Crossing =>
    ({ level, distance, mine: a, theirs: b, lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 });
  const spot = (p: Point, k: number) => `${Math.round(p.lat * k)}:${Math.round(p.lon * k)}`;

  // 1) рядом по времени: встреча или один день
  const fine = grid(theirs, 0.02);
  const longest = theirs.reduce((m, p) => Math.max(m, p.t1 - p.t0), 0);
  const window = Math.min(longest, 30 * DAY) + DAY;
  for (const a of mine) {
    for (const list of neighbours(fine, a, 0.02, 1000)) {
      for (let i = lowerBound(list, a.t0 - window); i < list.length && list[i].t0 <= a.t1 + DAY; i++) {
        const b = list[i];
        const d = distanceM(a.lat, a.lon, b.lat, b.lon);
        const level = classify(a, b, d);
        if (level) add(`t:${dayOf(a.t0, a.lon)}:${spot(a, 100)}`, cross(level, a, b, d));
      }
    }
  }

  // 2) то же место (до 200 м) в разные дни: одна запись на место
  const near = grid(theirs.filter((p) => p.acc <= 150), 0.002);
  const placed = new Set<string>();
  for (const a of mine) {
    const key = spot(a, 300);
    if (placed.has(key) || a.acc > 150) continue;
    search: for (const list of neighbours(near, a, 0.002, 200)) {
      for (const b of list) {
        const d = distanceM(a.lat, a.lon, b.lat, b.lon);
        if (d <= 200) {
          placed.add(key);
          add(`p:${key}`, cross('place', a, b, d));
          break search;
        }
      }
    }
  }

  // 3) общий город (~15 км): одна запись на крупную ячейку
  const coarse = grid(theirs, 0.2);
  const cities = new Set<string>();
  for (const a of mine) {
    const key = spot(a, 5);
    if (cities.has(key)) continue;
    search: for (const list of neighbours(coarse, a, 0.2, 15000)) {
      for (const b of list) {
        const d = distanceM(a.lat, a.lon, b.lat, b.lon);
        if (d <= 15000) {
          cities.add(key);
          add(`c:${key}`, cross('city', a, b, d));
          break search;
        }
      }
    }
  }

  return [...best.values()].sort((x, y) => RANK[x.level] - RANK[y.level] || x.mine.t0 - y.mine.t0);
}
