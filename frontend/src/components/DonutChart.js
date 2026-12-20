import { View, Text, StyleSheet, Dimensions } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { colors, text as t } from '../theme/theme';

// ─── НАСТРОЙКИ ДИАГРАММЫ ───────────────────────────────────────────
const CHART_SIZE = Math.min(Dimensions.get('window').width - 96, 240);
const RING_THICKNESS = CHART_SIZE * 0.16; // толщина кольца
const PAD_ANGLE = 0.035;                  // зазор между сегментами, радиан
const ACTIVE_GROW = 6;                    // на сколько px увеличивается выбранный сегмент
const DIM_OPACITY = 0.4;                   // прозрачность невыбранных сегментов при выборе
// ───────────────────────────────────────────────────────────────────

const createDonutPaths = (data, total, activeIndex) => {
  if (!total || !data?.length) return [];
  const cx = CHART_SIZE / 2, cy = CHART_SIZE / 2;
  const baseOuter = CHART_SIZE / 2 - ACTIVE_GROW - 2;
  const baseInner = baseOuter - RING_THICKNESS;
  const gap = data.length > 1 ? PAD_ANGLE : 0;
  const positive = data.filter((item) => item.amount > 0);
  const available = Math.PI * 2 - gap * positive.length;
  let current = -Math.PI / 2;
  return data.map((item, index) => {
    if (item.amount <= 0) return null;
    const angle = (item.amount / total) * available;
    const start = current + gap / 2;
    const end = start + angle;
    current = end + gap / 2;
    const isActive = index === activeIndex;
    const outerR = baseOuter + (isActive ? ACTIVE_GROW : 0);
    const innerR = baseInner - (isActive ? 2 : 0);
    const large = angle > Math.PI ? 1 : 0;
    const x1 = cx + outerR * Math.cos(start), y1 = cy + outerR * Math.sin(start);
    const x2 = cx + outerR * Math.cos(end), y2 = cy + outerR * Math.sin(end);
    const x3 = cx + innerR * Math.cos(end), y3 = cy + innerR * Math.sin(end);
    const x4 = cx + innerR * Math.cos(start), y4 = cy + innerR * Math.sin(start);
    return {
      color: item.color,
      isActive,
      path: `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 ${large} 0 ${x4} ${y4} Z`,
    };
  }).filter(Boolean);
};

export default function DonutChart({ data, total, centerLabel, centerAmount, activeIndex = null, changePercent = null }) {
  const paths = createDonutPaths(data, total, activeIndex);
  const baseOuter = CHART_SIZE / 2 - ACTIVE_GROW - 2;
  const baseInner = baseOuter - RING_THICKNESS;
  const ringRadius = (baseOuter + baseInner) / 2;
  const innerD = (baseInner - 6) * 2;
  const positiveCount = (data || []).filter((item) => item.amount > 0).length;
  return (
    <View style={styles.container}>
      <Svg width={CHART_SIZE} height={CHART_SIZE}>
        {paths.length === 0 && (
          <Circle cx={CHART_SIZE / 2} cy={CHART_SIZE / 2} r={ringRadius} fill="none" stroke={colors.surfaceMuted} strokeWidth={RING_THICKNESS} />
        )}
        {positiveCount === 1 && total > 0 ? (
          <Circle cx={CHART_SIZE / 2} cy={CHART_SIZE / 2}
            r={ringRadius + (activeIndex != null ? ACTIVE_GROW / 2 : 0)}
            fill="none" stroke={paths[0]?.color || colors.lavenderDark}
            strokeWidth={RING_THICKNESS + (activeIndex != null ? ACTIVE_GROW + 2 : 0)} />
        ) : paths.map((item, index) => (
          <Path key={index} d={item.path} fill={item.color}
            fillOpacity={activeIndex != null && !item.isActive ? DIM_OPACITY : 1} />
        ))}
      </Svg>
      <View style={[styles.center, { width: innerD, height: innerD, borderRadius: innerD / 2 }]}>
        <Text style={styles.centerLabel} numberOfLines={1}>{centerLabel}</Text>
        <Text style={styles.centerAmount} numberOfLines={1}>{centerAmount}</Text>
        {changePercent !== null && (
          <View style={[styles.changeIndicator, changePercent > 0 ? styles.changeUp : styles.changeDown]}>
            <Text style={[styles.changeText, changePercent > 0 ? styles.changeUpText : styles.changeDownText]}>
              {changePercent > 0 ? '↑' : '↓'} {Math.abs(changePercent).toFixed(0)}%
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: CHART_SIZE, height: CHART_SIZE, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  center: { position: 'absolute', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  centerLabel: { ...t.caption, color: colors.textMuted, fontSize: 11, marginBottom: 2 },
  centerAmount: { fontFamily: 'Ubuntu_700Bold', fontSize: 18, color: colors.text },
  changeIndicator: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, marginTop: 4 },
  changeUp: { backgroundColor: colors.terracotta + '22' },
  changeDown: { backgroundColor: colors.oliveDeep + '22' },
  changeText: { fontFamily: 'Ubuntu_500Medium', fontSize: 11 },
  changeUpText: { color: colors.terracotta },
  changeDownText: { color: colors.oliveDeep },
});