import { File, Paths } from 'expo-file-system';
import { Point } from './core/types';

const file = () => new File(Paths.document, 'points.json');

export async function loadPoints(): Promise<Point[]> {
  try {
    const f = file();
    return f.exists ? (JSON.parse(await f.text()) as Point[]) : [];
  } catch {
    return [];
  }
}

export function savePoints(points: Point[]) {
  const f = file();
  if (!f.exists) f.create();
  f.write(JSON.stringify(points));
}
