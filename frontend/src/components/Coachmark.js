import { useEffect, useState } from 'react';
import { View, Text, Pressable, useWindowDimensions } from 'react-native';
import { colors, radii, text as t } from '../theme/theme';

// Обучающая подсказка БЕЗ затемнения экрана:
// только обводка вокруг целевого элемента и окошко с описанием действия.
// Остальной экран остаётся полностью видимым и интерактивным.
export default function Coachmark({ target, container, message, onDismiss, layoutHeight }) {
  const [rect, setRect] = useState(null);
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      target?.current?.measureInWindow((x, y, width, height) => {
        container?.current?.measureInWindow((cx, cy, containerWidth, containerHeight) => {
          if (active && width > 0 && height > 0 && containerHeight > 0) {
            setRect({ x: x - cx, y: y - cy, width, height, containerWidth, containerHeight });
          }
        });
      });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [target, container, message, layoutHeight, screenWidth, screenHeight, fontScale]);
  if (!rect || !message) return null;
  const { x, y, width, height, containerWidth, containerHeight } = rect;
  // Оценка высоты окошка для решения, ставить его под целью или над целью.
  const tooltipHeight = Math.ceil(132 * Math.max(1, fontScale));
  const placeBelow = y + height + 12 + tooltipHeight < containerHeight - 8;
  const tooltipTop = placeBelow ? y + height + 12 : Math.max(8, y - tooltipHeight - 12);
  const arrowLeft = Math.max(24, Math.min(x + width / 2 - 26, containerWidth - 56));
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', inset: 0, zIndex: 50 }}>
      {/* Обводка целевого элемента — без тёмных масок */}
      <View pointerEvents="none" style={{
        position: 'absolute', left: x - 4, top: y - 4, width: width + 8, height: height + 8,
        borderWidth: 3, borderColor: colors.lavenderDark, borderRadius: radii.button,
        shadowColor: colors.lavenderDark, shadowOpacity: .35, shadowRadius: 10, elevation: 6,
      }} />
      {/* Окошко с описанием действия; тап по нему закрывает шаг */}
      <Pressable accessibilityRole="button" accessibilityLabel="Закрыть подсказку" onPress={onDismiss}
        style={{
          position: 'absolute', top: tooltipTop, left: 16, right: 16, padding: 16,
          borderRadius: radii.card, backgroundColor: colors.white,
          borderWidth: 1, borderColor: colors.lavender,
          shadowColor: colors.text, shadowOpacity: .2, shadowRadius: 12, elevation: 8,
        }}>
        <Text style={t.body}>{message}</Text>
        <Text style={[t.caption, { color: colors.lavenderDark, marginTop: 8 }]}>Понятно</Text>
        {/* Стрелка от окошка к целевому элементу */}
        <View style={{
          position: 'absolute', left: arrowLeft, width: 20, height: 20,
          transform: [{ rotate: '45deg' }], backgroundColor: colors.white,
          ...(placeBelow
            ? { top: -10, borderLeftWidth: 1, borderTopWidth: 1, borderLeftColor: colors.lavender, borderTopColor: colors.lavender }
            : { bottom: -10, borderRightWidth: 1, borderBottomWidth: 1, borderRightColor: colors.lavender, borderBottomColor: colors.lavender }),
        }} />
      </Pressable>
    </View>
  );
}