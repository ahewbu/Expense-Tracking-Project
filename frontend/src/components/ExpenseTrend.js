import { useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Path, Circle, Line, G, Rect, Text as SvgText } from 'react-native-svg';
import { colors, text as t } from '../theme/theme';
import { money } from './ui';

// ─── НАСТРОЙКИ ГРАФИКА ─────────────────────────────────────────────
// 'bars' — столбцы; 'area' — плавная линия с заливкой.
const CHART_TYPE = 'bars';
const CHART_HEIGHT = 220;  // высота графика, px
const GRID_LINES = 3;      // линии сетки (без нулевой)
const MAX_X_LABELS = 7;    // максимум подписей дат
const BAR_MAX_WIDTH = 28;  // максимум ширины столбца, px
const AXIS_WIDTH = 40;     // ширина фиксированной оси Y слева, px
// ───────────────────────────────────────────────────────────────────

const shortMoney = (value) => {
  if (value >= 1000000) return (value / 1000000).toFixed(1).replace('.0', '') + 'M';
  if (value >= 1000) return (value / 1000).toFixed(1).replace('.0', '') + 'k';
  return String(Math.round(value));
};
const niceMax = (value) => {
  if (value <= 0) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const step = value / power;
  const nice = step <= 1 ? 1 : step <= 2 ? 2 : step <= 5 ? 5 : 10;
  return nice * power;
};
const dayLabel = (iso) => { const p = (iso || '').split('-'); return p.length === 3 ? p[2] + '.' + p[1] : iso; };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothPath = (pts, top, bottom) => {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0].x},${pts[0].y}`;
  let d = `M ${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = clamp(p1.y + (p2.y - p0.y) / 6, top, bottom);
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = clamp(p2.y - (p3.y - p1.y) / 6, top, bottom);
    d += ` C ${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
};
const barPath = (x, y, w, h, r) => {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M ${x},${y + h} L ${x},${y + rr} Q ${x},${y} ${x + rr},${y} L ${x + w - rr},${y} Q ${x + w},${y} ${x + w},${y + rr} L ${x + w},${y + h} Z`;
};

const monthShort = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function ExpenseTrend({ series = [], monthly = false }) {
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState(null);
  if (!series.length) return <Text style={[t.caption, { textAlign: 'center', paddingVertical: 24 }]}>Нет расходов за выбранный период</Text>;
  const w = Math.max(Math.min(width - AXIS_WIDTH - 40, 720), series.length * 34);
  const h = CHART_HEIGHT, left = 8, right = 8, top = 34, bottom = 30;
  const innerW = w - left - right, innerH = h - top - bottom;
  const baseline = top + innerH;
  const max = niceMax(Math.max(1, ...series.map((p) => p.total)));
  const maxIndex = series.reduce((best, p, i, arr) => (p.total > arr[best].total ? i : best), 0);
  const selectedIndex = series.findIndex((point) => point.date === selected);
  const activeIndex = selectedIndex < 0 ? maxIndex : selectedIndex;
  const pointLabel = (date) => monthly ? monthLabel.format(new Date(date + 'T00:00:00Z')) : dayLabel(date);
  const slot = innerW / series.length;
  const barW = Math.min(BAR_MAX_WIDTH, slot * 0.6);
  const points = series.map((p, i) => ({
    x: CHART_TYPE === 'bars' ? left + slot * (i + 0.5) : left + innerW * (series.length === 1 ? 0.5 : i / (series.length - 1)),
    y: top + innerH * (1 - p.total / max),
  }));
  const line = CHART_TYPE === 'area' ? smoothPath(points, top, baseline) : '';
  const area = line ? `${line} L ${points.at(-1).x.toFixed(1)},${baseline} L ${points[0].x.toFixed(1)},${baseline} Z` : '';
  const xStep = Math.max(1, Math.ceil(series.length / MAX_X_LABELS));
  const grid = Array.from({ length: GRID_LINES + 1 }, (_, i) => (max / GRID_LINES) * i);
  const chipW = monthly ? 122 : 84, chipH = 36;
  const chipX = clamp(points[activeIndex].x - chipW / 2, 2, w - chipW - 2);
  const chipY = Math.max(2, points[activeIndex].y - chipH - 10);
  return (
    <View style={{ flexDirection: 'row' }}>
      {/* Фиксированная ось Y: не уезжает при горизонтальном скролле */}
      <View style={{ width: AXIS_WIDTH, height: CHART_HEIGHT }}>
        {grid.map((value, i) => {
          const y = top + innerH * (1 - value / max);
          return <Text key={i} style={{ position: 'absolute', top: y - 8, right: 6, fontSize: 11, color: colors.textMuted }}>{shortMoney(value)}</Text>;
        })}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="График динамики расходов">
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id="trendBar" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.lavenderDeep} stopOpacity=".9" />
              <Stop offset="1" stopColor={colors.lavender} stopOpacity=".45" />
            </LinearGradient>
            <LinearGradient id="trendArea" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.lavenderDeep} stopOpacity=".35" />
              <Stop offset="1" stopColor={colors.lavenderDeep} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          {/* Сетка привязана к тем же Y, что и подписи оси слева */}
          {grid.map((value, i) => {
            const y = top + innerH * (1 - value / max);
            return <Line key={i} x1={0} y1={y} x2={w} y2={y} stroke={colors.border} strokeWidth={1} strokeDasharray={i === 0 ? undefined : '4 4'} />;
          })}
          {CHART_TYPE === 'bars' && series.map((p, i) => (
            <Path key={i} d={barPath(points[i].x - barW / 2, points[i].y, barW, baseline - points[i].y, 7)}
              fill={i === activeIndex ? colors.lavenderDark : 'url(#trendBar)'} />
          ))}
          {CHART_TYPE === 'area' && series.length > 1 && <Path d={area} fill="url(#trendArea)" />}
          {CHART_TYPE === 'area' && series.length > 1 && <Path d={line} fill="none" stroke={colors.lavenderDark} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />}
          {CHART_TYPE === 'area' && points.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r={i === activeIndex ? 5 : 3.5} fill={i === activeIndex ? colors.lavenderDark : colors.lavenderDeep} stroke={colors.white} strokeWidth={2} />
          ))}
          {/* Даты под осью X */}
          {series.map((p, i) => (i % xStep === 0 || i === series.length - 1) && (
            <SvgText key={'x' + p.date} x={points[i].x} y={h - 6} textAnchor="middle" fontSize={11}
              fill={i === activeIndex ? colors.lavenderDark : colors.textMuted}
              fontWeight={i === activeIndex ? '700' : '400'}>{monthly ? monthShort[Number(p.date.slice(5, 7)) - 1] : dayLabel(p.date)}</SvgText>
          ))}
          {/* Чип с датой и суммой выбранного дня */}
          <G pointerEvents="none">
            <Rect x={chipX} y={chipY} width={chipW} height={chipH} rx={10} fill={colors.lavenderDark} />
            <SvgText x={chipX + chipW / 2} y={chipY + 14} textAnchor="middle" fontSize={10} fill={colors.white} opacity=".8">{pointLabel(series[activeIndex].date)}</SvgText>
            <SvgText x={chipX + chipW / 2} y={chipY + 28} textAnchor="middle" fontSize={12} fill={colors.white} fontWeight="700">{money(series[activeIndex].total)}</SvgText>
          </G>
          {/* Невидимые зоны нажатия: тап по столбцу/точке показывает его день и сумму */}
          {series.map((p, i) => (
            <Rect key={'hit' + p.date}
              x={CHART_TYPE === 'bars' ? left + slot * i : points[i].x - slot / 2}
              y={top} width={slot} height={innerH} fill="transparent"
              accessibilityRole="button"
              accessibilityLabel={`${pointLabel(p.date)}: ${money(p.total)}`}
              onPress={() => setSelected(selected === p.date ? null : p.date)} />
          ))}
        </Svg>
      </ScrollView>
    </View>
  );
}