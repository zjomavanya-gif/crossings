export function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * r) / 2) ** 2 +
    Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
/** Номер местных суток, оценённых по долготе (без базы часовых поясов). */
export const dayOf = (t: number, lon: number) => Math.floor((t + (lon / 15) * 3600e3) / 86400e3);
