import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import TcpSocket from 'react-native-tcp-socket';
import QRCode from 'react-native-qrcode-svg';
import { decodeBase64, encodeBase64 } from 'tweetnacl-util';
import { applyFilter, frequentPlaces, parseCutoff, Settings } from '../core/match';
import { hostExchange, joinExchange, LAN, Tcp } from '../core/exchange';
import { distanceM } from '../core/geo';
import { open, seal } from '../core/payload';
import { Point } from '../core/types';
import { Button, s } from './kit';

const PORT = 47831;

const ask = (title: string, message: string) =>
  new Promise<boolean>((resolve) => Alert.alert(title, message, [
    { text: 'Нет', style: 'cancel', onPress: () => resolve(false) },
    { text: 'Да', onPress: () => resolve(true) },
  ], { cancelable: false }));

export function ExchangeScreen({ points, settings, onSettings, onPartner }: {
  points: Point[];
  settings: Settings;
  onSettings: (s: Settings) => void;
  onPartner: (mine: Point[], theirs: Point[]) => void;
}) {
  const places = useMemo(() => frequentPlaces(points), [points]);
  const zones = settings.zones ?? places.slice(0, 1).map(({ lat, lon }) => ({ lat, lon }));
  // показываем частые места и ранее скрытые, даже если они уже не в топе
  const rows = [
    ...zones.map((z) => ({ ...z, days: places.find((p) => distanceM(p.lat, p.lon, z.lat, z.lon) < 100)?.days })),
    ...places.filter((p) => !zones.some((z) => distanceM(p.lat, p.lon, z.lat, z.lon) < 100)),
  ];
  const isHidden = (p: { lat: number; lon: number }) => zones.some((z) => distanceM(p.lat, p.lon, z.lat, z.lon) < 100);
  const toggle = (p: { lat: number; lon: number }, hide: boolean) => {
    stop(); // старый QR отдал бы данные со старыми настройками
    const others = zones.filter((z) => distanceM(p.lat, p.lon, z.lat, z.lon) >= 100);
    onSettings({ ...settings, zones: hide ? [...others, { lat: p.lat, lon: p.lon }] : others });
  };

  const [qr, setQr] = useState('');
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState('');
  const [camera, requestCamera] = useCameraPermissions();
  const cleanup = useRef<() => void>(() => {});
  const joined = useRef(false); // камера присылает один и тот же код много раз
  useEffect(() => () => cleanup.current(), []);

  const cutoff = parseCutoff(settings.before);
  const shared = useMemo(() => (cutoff
    ? applyFilter(points, { ...cutoff, zones: zones.map((z) => ({ ...z, radius: 500 })) })
    : []), [points, settings, places]);

  const stop = (message = '') => {
    cleanup.current();
    cleanup.current = () => {};
    setQr('');
    setScanning(false);
    setStatus(message);
  };
  const session = (key: Uint8Array) => ({
    decode: (line: string) => open(line, key),
    message: () => seal(shared, key, Crypto.getRandomBytes(24)) + '\n',
    done: (theirs: Point[]) => {
      onPartner(shared, theirs);
      setQr('');
      setStatus('Готово, открой «Список» или «Карта».');
    },
    fail: (reason: 'network' | 'declined') => stop(reason === 'declined' ? 'Отменено' :
      'Соединение не удалось или партнёр отказался. Проверьте, что оба телефона в одной Wi-Fi сети.'),
  });

  const host = async () => {
    stop();
    try {
      const ip = await Network.getIpAddressAsync();
      const net = await Network.getNetworkStateAsync();
      if (!LAN.test(ip) || net.type === Network.NetworkStateType.CELLULAR)
        return setStatus('Нет Wi-Fi адреса. Если этот телефон раздаёт точку доступа, пусть QR покажет второй.');
      const key = Crypto.getRandomBytes(32);
      cleanup.current = hostExchange(TcpSocket as unknown as Tcp, PORT, {
        ...session(key),
        confirm: () => ask('Партнёр подключился', `Отправить в ответ ${shared.length} своих точек и сравнить?`),
      });
      setQr(JSON.stringify({ app: 'crossings', ip, port: PORT, key: encodeBase64(key) }));
    } catch {
      stop('Не удалось открыть соединение.');
    }
  };

  const scan = async () => {
    stop();
    if (!camera?.granted && !(await requestCamera()).granted) return setStatus('Нужен доступ к камере.');
    joined.current = false;
    setScanning(true);
  };

  const join = async (data: string) => {
    if (joined.current) return;
    joined.current = true;
    setScanning(false);
    try {
      const info = JSON.parse(data) as { app: string; ip: string; port: number; key: string };
      const key = decodeBase64(info.key);
      // только адреса локальной сети
      if (info.app !== 'crossings' || info.port !== PORT || !LAN.test(info.ip) || key.length !== 32) throw new Error();
      if (!(await ask('Обмен данными', `Отправить партнёру ${shared.length} своих точек?`))) return;
      setStatus('Жду подтверждения партнёра…');
      cleanup.current = joinExchange(TcpSocket as unknown as Tcp, info.ip, info.port, session(key));
    } catch {
      setStatus('Это не код приложения.');
    }
  };

  return (
    <ScrollView contentContainerStyle={s.screen}>
      <Text style={s.h}>Обмен</Text>
      <Text style={s.p}>Партнёр получит {shared.length} из {points.length} точек. Его копия нигде не сохраняется.</Text>
      <Text style={s.p}>Только до даты знакомства (ГГГГ-ММ-ДД, можно пусто):</Text>
      <TextInput style={s.input} value={settings.before} onChangeText={(before) => { stop(); onSettings({ ...settings, before }); }} placeholder="2025-01-31" autoCapitalize="none" />
      {!cutoff && <Text style={[s.p, { color: '#e0245e' }]}>Неверная дата. Обмен отключён.</Text>}
      {rows.length > 0 && <Text style={s.p}>Скрыть частые места (радиус 500 м):</Text>}
      {rows.map((p) => (
        <View key={`${p.lat}:${p.lon}`} style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
          <Text style={s.p}>{p.lat.toFixed(3)}, {p.lon.toFixed(3)}{p.days ? ` · дней: ${p.days}` : ''}</Text>
          <Switch value={isHidden(p)} onValueChange={(v) => toggle(p, v)} />
        </View>
      ))}
      <Button title="Показать QR-код" onPress={host} disabled={!shared.length} />
      <Button title="Сканировать QR партнёра" onPress={scan} disabled={!shared.length} />
      {!!qr && <View style={{ alignSelf: 'center', padding: 16, backgroundColor: '#fff' }}><QRCode value={qr} size={240} /></View>}
      {scanning && <CameraView style={{ height: 320, borderRadius: 12 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => join(data)} />}
      {(!!qr || scanning) && <Button ghost title="Отмена" onPress={() => stop()} />}
      {!!status && <Text style={s.p}>{status}</Text>}
    </ScrollView>
  );
}
