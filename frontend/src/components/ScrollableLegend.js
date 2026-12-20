import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { colors, radii, text as t } from '../theme/theme';

// Легенда-ключ: кнопка "Все" + цвет и название категорий.
// Тап по чипу выбирает категорию (повторный тап снимает выбор) — onSelect(index | null).
// Тап по "Все" всегда сбрасывает выбор.
export default function ScrollableLegend({ data, selectedIndex = null, onSelect }) {
  if (!data?.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.container}>
      {/* Кнопка "Все" — всегда первая, сбрасывает выбор */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: selectedIndex === null }}
        accessibilityLabel="Показать общую сумму по всем категориям"
        onPress={() => onSelect?.(null)}
        style={[styles.legendItem, selectedIndex === null && styles.legendItemSelected]}
      >
        <View style={[styles.dot, { backgroundColor: colors.lavenderDark }]} />
        <Text style={[styles.name, selectedIndex === null && styles.nameSelected]} numberOfLines={1}>Все</Text>
      </Pressable>
      {/* Категории */}
      {data.map((item, index) => {
        const selected = selectedIndex === index;
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`Показать категорию ${item.name} на диаграмме`}
            onPress={() => onSelect?.(selected ? null : index)}
            style={[styles.legendItem, selected && styles.legendItemSelected]}
          >
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text style={[styles.name, selected && styles.nameSelected]} numberOfLines={1}>{item.name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 4, gap: 8 },
  legendItem: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.surfaceMuted, borderRadius: radii.chip,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  legendItemSelected: {
    backgroundColor: colors.lavenderSoft,
    borderWidth: 1, borderColor: colors.lavenderDark,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { ...t.caption, color: colors.text, maxWidth: 160 },
  nameSelected: { color: colors.lavenderDark, fontFamily: 'Ubuntu_500Medium' },
});