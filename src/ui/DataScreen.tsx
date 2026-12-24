import { useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { compact } from '../core/match';
import { Point } from '../core/types';
import { importFiles, importGallery } from '../importers';
import { Button, s } from './kit';

const NAMES = { timeline: 'Хронология', photo: 'Фото и видео', email: 'Письма', calendar: 'Календарь', track: 'Треки', other: 'Соцсети, такси, прочее' };

export function DataScreen({ points, onChange }: { points: Point[]; onChange: (p: Point[]) => void }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<Point[]>) => {
    setBusy(true);
    try {
      const added = await job();
      if (added.length) onChange(compact(points.concat(added)));
    } catch (e) {
      Alert.alert('Ошибка импорта', String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={s.screen}>
      <Text style={s.h}>Мои данные: {points.length} точек</Text>
      {Object.entries(NAMES).map(([src, name]) => {
        const n = points.reduce((c, p) => c + (p.src === src ? 1 : 0), 0);
        return n ? <Text key={src} style={s.p}>{name}: {n}</Text> : null;
      })}
      <Button title="Просканировать галерею" disabled={busy} onPress={() => run(async () => {
        const found = await importGallery(setStatus);
        if (!found.length) setStatus('Фото с геометкой не найдены. Проверьте, что приложению разрешён доступ к фото и их местоположению.');
        return found;
      })} />
      <Button title="Загрузить файлы и архивы" disabled={busy} onPress={() => run(async () => {
        const res = await importFiles(setStatus);
        setStatus(res.notes.join('\n'));
        return res.points;
      })} />
      {!!status && <Text style={s.p}>{status}</Text>}
      <View style={s.card}>
        <Text style={s.p}>Где взять файлы:</Text>
        <Text style={s.p}>• Хронология (Android): Настройки → Местоположение → Службы геолокации → Хронология → Экспорт.</Text>
        <Text style={s.p}>• Хронология (iPhone): Google Maps → профиль → Настройки → Местоположение и конфиденциальность → Экспорт.</Text>
        <Text style={s.p}>• Google Фото, почта, календарь: takeout.google.com (ZIP).</Text>
        <Text style={s.p}>• Instagram и Facebook: «Скачать информацию», формат JSON.</Text>
        <Text style={s.p}>• Strava: GPX-треки. Uber: CSV из запроса своих данных.</Text>
      </View>
      <Button ghost title="Удалить все мои данные" disabled={busy || !points.length} onPress={() =>
        Alert.alert('Удалить данные?', 'Все импортированные точки будут стёрты из приложения.', [
          { text: 'Отмена', style: 'cancel' },
          { text: 'Удалить', style: 'destructive', onPress: () => onChange([]) },
        ])} />
    </ScrollView>
  );
}
