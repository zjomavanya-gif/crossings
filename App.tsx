import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { findCrossings, Settings } from './src/core/match';
import { loadSettings, saveSettings } from './src/settings';
import { Point } from './src/core/types';
import { loadPoints, savePoints } from './src/store';
import { DataScreen } from './src/ui/DataScreen';
import { ExchangeScreen } from './src/ui/ExchangeScreen';
import { ListScreen } from './src/ui/ListScreen';
import { mapHtml } from './src/ui/mapHtml';

const TABS = ['Данные', 'Обмен', 'Список', 'Карта'] as const;

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Данные');
  const [points, setPoints] = useState<Point[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  // данные партнёра живут только в памяти
  const [pair, setPair] = useState<{ mine: Point[]; theirs: Point[] }>({ mine: [], theirs: [] });
  useEffect(() => { loadPoints().then(setPoints); loadSettings().then(setSettings); }, []);

  const crossings = useMemo(() => findCrossings(pair.mine, pair.theirs), [pair]);
  const html = useMemo(() => mapHtml(pair.mine, pair.theirs, crossings), [pair, crossings]);

  const change = (p: Point[]) => {
    setPoints(p);
    setPair({ mine: [], theirs: [] });
    savePoints(p);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#f2f1fa' }}>
        <StatusBar style="dark" />
        <View style={{ flex: 1 }}>
          {points === null || settings === null ? null
            : tab === 'Данные' ? <DataScreen points={points} onChange={change} />
            : tab === 'Обмен' ? <ExchangeScreen points={points} settings={settings} onSettings={(v) => { setSettings(v); saveSettings(v); }} onPartner={(mine, theirs) => setPair({ mine, theirs })} />
            : tab === 'Список' ? <ListScreen crossings={crossings} />
            : <WebView source={{ html }} originWhitelist={['*']} />}
        </View>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: '#ddd', backgroundColor: '#fff' }}>
          {TABS.map((t) => (
            <Pressable key={t} style={{ flex: 1, padding: 14, alignItems: 'center' }} onPress={() => setTab(t)}>
              <Text style={{ fontWeight: t === tab ? '700' : '400', color: t === tab ? '#5b4bdb' : '#666' }}>{t}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
