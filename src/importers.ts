import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Media from 'expo-media-library/legacy';
import { parseFile } from './core/parsers';
import { Point } from './core/types';

export type Progress = (text: string) => void;
const pause = () => new Promise((r) => setTimeout(r, 30));

export async function importFiles(progress: Progress) {
  const picked = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' });
  const points: Point[] = [];
  const notes: string[] = [];
  if (picked.canceled) return { points, notes };
  for (const asset of picked.assets) {
    progress(`Читаю ${asset.name}…`);
    await pause();
    const file = new File(asset.uri);
    try {
      if ((asset.size ?? 0) > 150e6) {
        notes.push(`${asset.name}: больше 150 МБ, раздели архив на части`);
        continue;
      }
      const res = parseFile(asset.name, await file.bytes());
      for (const p of res.points) points.push(p);
      notes.push(`${asset.name}: ${res.points.length} точек${res.failed ? `, не прочитано файлов: ${res.failed}` : ''}`);
    } catch {
      notes.push(`${asset.name}: не удалось прочитать`);
    } finally {
      if (file.exists) file.delete(); // копия в кэше больше не нужна
    }
  }
  return { points, notes };
}

export async function importGallery(progress: Progress): Promise<Point[]> {
  const perm = await Media.requestPermissionsAsync(false, ['photo', 'video']);
  if (!perm.granted) throw new Error('Нет доступа к фото');
  const points: Point[] = [];
  let after: string | undefined;
  let done = 0;
  for (;;) {
    const page = await Media.getAssetsAsync({ first: 200, after, mediaType: ['photo', 'video'] });
    for (let i = 0; i < page.assets.length; i += 10) {
      const infos = await Promise.all(page.assets.slice(i, i + 10).map((a) =>
        Media.getAssetInfoAsync(a, { shouldDownloadFromNetwork: false }).catch(() => null)));
      for (const info of infos) {
        const l = info?.location;
        if (!info || !l) continue;
        const lat = Number(l.latitude), lon = Number(l.longitude);
        if ((lat || lon) && info.creationTime) points.push({ lat, lon, t0: info.creationTime, t1: info.creationTime, acc: 30, src: 'photo' });
      }
      done += infos.length;
      progress(`Фото и видео: ${done} из ${page.totalCount}, с геометкой ${points.length}`);
    }
    if (!page.hasNextPage) return points;
    after = page.endCursor;
  }
}
