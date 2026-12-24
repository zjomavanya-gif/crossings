import { File, Paths } from 'expo-file-system';
import { Settings } from './core/match';

const file = () => new File(Paths.document, 'settings.json');

export async function loadSettings(): Promise<Settings> {
  try {
    const f = file();
    if (f.exists) return JSON.parse(await f.text()) as Settings;
  } catch { /* повреждённый файл: берём значения по умолчанию */ }
  return { before: '', zones: null };
}

export function saveSettings(s: Settings) {
  const f = file();
  if (!f.exists) f.create();
  f.write(JSON.stringify(s));
}
