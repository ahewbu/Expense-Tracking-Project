import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Path, Circle, Line, Text as SvgText } from 'react-native-svg';
import { colors, text as t } from '../theme/theme';
export default function ExpenseTrend({ series = [] }) {
  const { width } = useWindowDimensions();
  if (!series.length) return <Text style={t.body}>Нет данных для графика</Text>;
  const w = Math.max(Math.min(width - 48, 720), series.length * 18), h = 210, left = 42, bottom = 32;
  const max = Math.max(1, ...series.map((point) => point.total));
  const points = series.map((point, index) => ({ x: left + (w - left - 12) * index / Math.max(1, series.length - 1), y: 12 + (h - bottom - 12) * (1 - point.total / max) }));
  const line = points.map((point, index) => (index ? 'L' : 'M') + point.x + ',' + point.y).join(' ');
  return <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="График динамики расходов">
    <Svg width={w} height={h}>
      <Defs><LinearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={colors.lavender} stopOpacity=".5" /><Stop offset="1" stopColor={colors.lavender} stopOpacity="0" /></LinearGradient></Defs>
      <Line x1={left} y1={h - bottom} x2={w} y2={h - bottom} stroke={colors.border} />
      <SvgText x={0} y={20} fill={colors.textMuted} fontSize={12}>{max.toFixed(0)}</SvgText><SvgText x={20} y={h - bottom} fill={colors.textMuted} fontSize={12}>0</SvgText>
      <Path d={line + ' L' + points.at(-1).x + ',' + (h - bottom) + ' L' + left + ',' + (h - bottom) + ' Z'} fill="url(#trendFill)" />
      <Path d={line} fill="none" stroke={colors.lavenderDark} strokeWidth={2} />
      {points.map((point, i) => <Circle key={i} cx={point.x} cy={point.y} r={3} fill={colors.lavenderDark} />)}
      {series.map((point, i) => (i % Math.max(1, Math.ceil(series.length / 8)) === 0 || i === series.length - 1) &&
        <SvgText key={point.date} x={points[i].x} y={h - 8} textAnchor="middle" fill={colors.textMuted} fontSize={12}>{point.date.slice(5)}</SvgText>)}
    </Svg>
  </ScrollView>;
}
