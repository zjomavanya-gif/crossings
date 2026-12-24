import { Pressable, StyleSheet, Text } from 'react-native';

export function Button({ title, onPress, disabled, ghost }: { title: string; onPress: () => void; disabled?: boolean; ghost?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[s.btn, ghost && s.ghost, disabled && { opacity: 0.4 }]}>
      <Text style={[s.label, ghost && { color: s.ghost.borderColor }]}>{title}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  h: { fontSize: 22, fontWeight: '700', color: '#1b1b2f' },
  p: { fontSize: 15, color: '#444', lineHeight: 21 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 4 },
  btn: { backgroundColor: '#5b4bdb', borderRadius: 12, padding: 14, alignItems: 'center' },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#5b4bdb' },
  label: { color: '#fff', fontSize: 16, fontWeight: '600' },
  input: { backgroundColor: '#fff', borderRadius: 10, padding: 12, fontSize: 16 },
});
