import { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { colors, text as t } from '../theme/theme';
export default function Coachmark({ target, container, message, onDismiss }) {
  const [rect, setRect] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      target?.current?.measureInWindow((x, y, width, height) => {
        container?.current?.measureInWindow((cx, cy) => setRect({ x: x - cx, y: y - cy, width, height }));
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [target, message]);
  if (!rect || !message) return null;
  const { x, y, width, height } = rect;
  return <View pointerEvents="box-none" style={{ position: 'absolute', inset: 0, zIndex: 50 }}>
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: Math.max(0, y - 4), backgroundColor: colors.overlay }} />
    <View pointerEvents="none" style={{ position: 'absolute', top: y + height + 4, bottom: 0, left: 0, right: 0, backgroundColor: colors.overlay }} />
    <View pointerEvents="none" style={{ position: 'absolute', top: y - 4, height: height + 8, left: 0, width: Math.max(0, x - 4), backgroundColor: colors.overlay }} />
    <View pointerEvents="none" style={{ position: 'absolute', top: y - 4, height: height + 8, left: x + width + 4, right: 0, backgroundColor: colors.overlay }} />
    <View pointerEvents="none" style={{ position: 'absolute', left: x - 4, top: y - 4, width: width + 8, height: height + 8, borderWidth: 3, borderColor: colors.lavenderDark, borderRadius: 16 }} />
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть подсказку" onPress={onDismiss}
      style={{ position: 'absolute', top: Math.max(12, y - 130), left: 16, right: 16, padding: 16, borderRadius: 20, backgroundColor: colors.white,
        borderWidth: 1, borderColor: colors.lavender, shadowColor: colors.text, shadowOpacity: .2, shadowRadius: 12, elevation: 8 }}>
      <Text style={t.body}>{message}</Text><Text style={[t.caption, { color: colors.lavenderDark, marginTop: 8 }]}>Понятно</Text>
      <View style={{ position: 'absolute', bottom: -10, left: Math.max(20, Math.min(x - 16 + width / 2, 260)), width: 20, height: 20, transform: [{ rotate: '45deg' }], backgroundColor: colors.white }} />
    </Pressable>
  </View>;
}
