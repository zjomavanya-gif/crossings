export type Source = 'timeline' | 'photo' | 'email' | 'calendar' | 'track' | 'other';

/** Одна запись "где и когда". t0/t1 в миллисекундах UTC, acc в метрах. */
export interface Point {
  lat: number;
  lon: number;
  t0: number;
  t1: number;
  acc: number;
  src: Source;
}

export type Level = 'meet' | 'day' | 'place' | 'city';

export interface Crossing {
  level: Level;
  lat: number;
  lon: number;
  distance: number;
  mine: Point;
  theirs: Point;
}
