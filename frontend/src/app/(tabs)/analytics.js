import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, Pressable, View, ActivityIndicator } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../../theme/categoryIcon';
import { getStatsSummary, errorMessage } from '../../api/transactions';
import { subscribeChanges } from '../../utils/events';
import { Page, Header, Button, ErrorText, money, s } from '../../components/ui';
import CalendarRange from '../../components/CalendarRange';
import DonutChart from '../../components/DonutChart';
import ExpenseTrend from '../../components/ExpenseTrend';
import ScrollableLegend from '../../components/ScrollableLegend';
import { colors, text as t } from '../../theme/theme';

const PRESETS = [['week','Эта неделя'],['month','Этот месяц'],['last_month','Прошлый месяц'],['year','Этот год'],['all','Всё время'],['custom','Свой период']];

export default function AnalyticsScreen() {
  const [preset, setPreset] = useState('month'), [range, setRange] = useState({}), [calendar, setCalendar] = useState(false);
  const [data, setData] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [activeCategory, setActiveCategory] = useState(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const id = ++generation.current; setBusy(true); setError('');
    try {
      const result = await getStatsSummary(
        preset === 'custom' ? range.from : undefined,
        preset === 'custom' ? range.to : undefined,
        preset,
      );
      if (id === generation.current) {
        const { from_date, to_date } = result.period;
        const days = (Date.parse(to_date) - Date.parse(from_date)) / 86400000;
        setData({ ...result, monthly: preset === 'year' || preset === 'all' || days > 93 });
        setActiveCategory(null);
      }
    } catch (e) { if (id === generation.current) setError(errorMessage(e)); }
    finally { if (id === generation.current) setBusy(false); }
  }, [preset, range]);
  useFocusEffect(useCallback(() => {
    load(); const unsubscribe = subscribeChanges((type) => { if (type === 'data') load(); });
    return () => { generation.current++; unsubscribe(); };
  }, [load]));
  const categories = data?.by_category || [], total = data?.total || 0;
  const chart = categories.map((c) => ({ name: c.category_name, amount: c.total, color: c.color || colors.lavenderDark }));
  const active = activeCategory != null ? chart[activeCategory] : null;
  return <Page scroll><Header title="Аналитика" />
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 20 }}>
      {PRESETS.map(([key, title]) => <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: preset === key }}
        onPress={() => key === 'custom' ? setCalendar(true) : setPreset(key)}
        style={{ minHeight: 44, padding: 12, borderRadius: 24, backgroundColor: preset === key ? colors.lavenderDark : colors.white }}>
        <Text style={[t.caption, { color: preset === key ? colors.white : colors.text }]}>{title}</Text>
      </Pressable>)}
    </ScrollView>
    <ErrorText message={error} />{error && <Button title="Повторить" onPress={load} secondary />}
    {busy && <ActivityIndicator color={colors.lavenderDark} accessibilityLabel="Загрузка аналитики" />}
    {data && <>
      <Text style={[t.caption, { textAlign: 'center', marginBottom: 16 }]}>{data.period.from_date} — {data.period.to_date}</Text>
      <View style={s.card}>
        <Text style={[t.h2, { marginBottom: 16 }]}>Расходы по категориям</Text>
        <DonutChart data={chart} total={total} activeIndex={activeCategory}
          centerLabel={active ? active.name : 'Всего за период'}
          centerAmount={active ? money(active.amount) : money(total)} />
        {total > 0 && <View style={{ marginTop: 12 }}>
          <ScrollableLegend data={chart} selectedIndex={activeCategory} onSelect={setActiveCategory} />
        </View>}
        {total === 0 && <Text style={[t.body, { textAlign: 'center', marginVertical: 16 }]}>Нет подтверждённых расходов за этот период</Text>}
        {categories.map((category) => <View key={category.category_id || 'other'} style={{ marginTop: 16 }}>
          <View style={s.row}><Ionicons name={resolveCategoryIcon(category.icon)} color={category.color || colors.lavenderDark} size={22} />
            <Text style={[t.body, { flex: 1 }]}>{category.category_name}</Text><Text style={t.caption}>{category.percentage.toFixed(1)}%</Text><Text style={t.amount}>{money(category.total)}</Text>
          </View>
          <View style={{ marginTop: 8, height: 4, borderRadius: 4, backgroundColor: colors.surfaceMuted }}><View style={{ width: Math.min(100, category.percentage) + '%', height: 4, backgroundColor: category.color || colors.lavenderDark, borderRadius: 4 }} /></View>
        </View>)}
      </View>
      <View style={s.card}>
        <Text style={[t.h2, { marginBottom: 4 }]}>Динамика расходов</Text>
        <Text style={[t.caption, { marginBottom: 16 }]}>По дням за выбранный период</Text>
        <ExpenseTrend key={data.period.from_date + data.period.to_date + data.monthly}
          series={data.series || []} monthly={data.monthly} />
      </View>
      <View style={[s.card, { backgroundColor: colors.oliveSoft }]}>
        <Text style={[t.body, { color: colors.oliveDeep }]}>Средний расход за день</Text>
        <Text style={[t.h1, { marginVertical: 12, color: colors.oliveDeep }]}>{money(data.average_daily)}</Text>
        {data.delta_percent != null && <View style={s.row}><Ionicons name={data.delta_percent > 0 ? 'arrow-up' : 'arrow-down'} size={18} color={data.delta_percent > 0 ? colors.terracotta : colors.oliveDeep} />
          <Text style={[t.body, { color: data.delta_percent > 0 ? colors.terracotta : colors.oliveDeep }]}>{Math.abs(data.delta_percent).toFixed(1)}% к предыдущему периоду</Text></View>}
        <Text style={[t.caption, { marginTop: 8, color: colors.oliveDeep }]}>Учтены календарные дни, включая дни без расходов</Text>
      </View>
    </>}
    <CalendarRange visible={calendar} initialFrom={range.from} initialTo={range.to} onClose={() => setCalendar(false)}
      onApply={(from, to) => { setRange({ from, to }); setPreset('custom'); setCalendar(false); }} />
  </Page>;
}