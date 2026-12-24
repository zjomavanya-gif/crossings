import { FlatList, Text, View } from 'react-native';
import { Crossing, Level } from '../core/types';
import { s } from './kit';

export const LEVELS: Record<Level, [string, string]> = {
  meet: ['Были рядом', '#e0245e'],
  day: ['Один день, рядом', '#f4900c'],
  place: ['Одно место, разные дни', '#5b4bdb'],
  city: ['Общий город', '#6b7280'],
};

export function ListScreen({ crossings }: { crossings: Crossing[] }) {
  const sorted = [...crossings].sort((a, b) => a.mine.t0 - b.mine.t0);
  const date = (t: number) => new Date(t).toLocaleDateString('ru-RU');
  return (
    <FlatList
      data={sorted}
      keyExtractor={(_, i) => String(i)}
      contentContainerStyle={s.screen}
      ListHeaderComponent={<Text style={s.h}>Пересечения: {sorted.length}</Text>}
      ListEmptyComponent={<Text style={s.p}>Пока пусто. Сначала сделайте обмен.</Text>}
      renderItem={({ item: c }) => (
        <View style={[s.card, { borderLeftWidth: 5, borderLeftColor: LEVELS[c.level][1] }]}>
          <Text style={[s.p, { fontWeight: '700' }]}>{LEVELS[c.level][0]}</Text>
          <Text style={s.p}>Я: {date(c.mine.t0)} · партнёр: {date(c.theirs.t0)}</Text>
          <Text style={s.p}>{Math.round(c.distance)} м · {c.lat.toFixed(4)}, {c.lon.toFixed(4)}</Text>
        </View>
      )}
    />
  );
}
