import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, Pressable, View, ActivityIndicator } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getStatsSummary, errorMessage } from '../../api/transactions';
import { subscribeChanges } from '../../utils/events';
import { Page, Header, Button, ErrorText, money, s } from '../../components/ui';
import CalendarRange from '../../components/CalendarRange';
import DonutChart from '../../components/DonutChart';
import ExpenseTrend from '../../components/ExpenseTrend';
import { colors, text as t } from '../../theme/theme';
const PRESETS = [['week','Эта неделя'],['month','Этот месяц'],['last_month','Прошлый месяц'],['year','Этот год'],['all','Всё время'],['custom','Свой период']];
export default function AnalyticsScreen() {
  const [preset, setPreset] = useState('month'), [range, setRange] = useState({}), [calendar, setCalendar] = useState(false);
  const [data, setData] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const generation = useRef(0);
  const load = useCallback(async () => {
    const id = ++generation.current; setBusy(true); setError('');
    try {
      const result = await getStatsSummary(
        preset === 'custom' ? range.from : undefined,
        preset === 'custom' ? range.to : undefined,
        preset,
      );
      if (id === generation.current) setData(result);
    } catch (e) { if (id === generation.current) setError(errorMessage(e)); }
    finally { if (id === generation.current) setBusy(false); }
  }, [preset, range]);
  useFocusEffect(useCallback(() => {
    load(); const unsubscribe = subscribeChanges((type) => { if (type === 'data') load(); });
    return () => { generation.current++; unsubscribe(); };
  }, [load]));
  const categories = data?.by_category || [], total = data?.total || 0;
  const chart = categories.map((c) => ({ name: c.category_name, amount: c.total, color: c.color || colors.lavenderDark }));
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
      <View style={s.card}><DonutChart data={chart} total={total} centerLabel="Всего за период" centerAmount={money(total)} />
        {total === 0 && <Text style={[t.body, { textAlign: 'center', marginVertical: 16 }]}>Нет подтверждённых расходов за этот период</Text>}
        {categories.map((category) => <View key={category.category_id || 'other'} style={{ marginTop: 16 }}>
          <View style={s.row}><Ionicons name={category.icon || 'cube-outline'} color={category.color || colors.lavenderDark} size={22} />
            <Text style={[t.body, { flex: 1 }]}>{category.category_name}</Text><Text style={t.caption}>{category.percentage.toFixed(1)}%</Text><Text style={t.amount}>{money(category.total)}</Text>
          </View><View style={{ marginTop: 8, height: 4, borderRadius: 4, backgroundColor: colors.surfaceMuted }}><View style={{ width: Math.min(100, category.percentage) + '%', height: 4, backgroundColor: category.color || colors.lavenderDark, borderRadius: 4 }} /></View>
        </View>)}
      </View>
      <View style={s.card}><Text style={[t.h2, { marginBottom: 20 }]}>Динамика расходов</Text><ExpenseTrend series={data.series} /></View>
      <View style={s.card}><Text style={t.body}>Средний расход за день</Text><Text style={[t.h1, { marginVertical: 12 }]}>{money(data.average_daily)}</Text>
        {data.delta_percent != null && <View style={s.row}><Ionicons name={data.delta_percent > 0 ? 'arrow-up' : 'arrow-down'} size={18} color={data.delta_percent > 0 ? colors.terracotta : colors.oliveDeep} />
          <Text style={[t.body, { color: data.delta_percent > 0 ? colors.terracotta : colors.oliveDeep }]}>{Math.abs(data.delta_percent).toFixed(1)}% к предыдущему периоду</Text></View>}
        <Text style={[t.caption, { marginTop: 8 }]}>Учтены календарные дни, включая дни без расходов</Text>
      </View>
      {!!data.category_comparison?.length && <View style={s.card}><Text style={[t.h2, { marginBottom: 16 }]}>Изменения по категориям</Text>
        {data.category_comparison.map((c) => <View key={c.category_id} style={{ marginBottom: 12 }}><Text style={t.body}>{c.category_name}</Text>
          <Text style={t.caption}>{money(c.previous)} → {money(c.current)}{c.delta_percent == null ? '' : ' · ' + (c.delta_percent > 0 ? '+' : '') + c.delta_percent + '%'}</Text></View>)}
      </View>}
    </>}
    <CalendarRange visible={calendar} initialFrom={range.from} initialTo={range.to} onClose={() => setCalendar(false)}
      onApply={(from, to) => { setRange({ from, to }); setPreset('custom'); setCalendar(false); }} />
  </Page>;
}
