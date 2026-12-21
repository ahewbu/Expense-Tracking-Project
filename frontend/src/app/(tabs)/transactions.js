import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, Platform, Text, TextInput, Pressable, View, ActivityIndicator, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../../theme/categoryIcon';
import { getTransactionPage, getCategories, updateTransaction, deleteTransaction, exportTransactions, errorMessage } from '../../api/transactions';
import { Page, Header, IconButton, Button, Field, Sheet, Confirm, ErrorText, money, s } from '../../components/ui';
import CalendarRange, { formatDay } from '../../components/CalendarRange';
import TransactionCard from '../../components/TransactionCard';
import { subscribeChanges } from '../../utils/events';
import { showToast } from '../../utils/toast';
import { colors, text as t } from '../../theme/theme';

// ─── НАСТРОЙКИ СПИСКА ТРАТ ─────────────────────────────────────────
// «Ширина» карточки = её меньшая сторона (толщина), px. Нижняя граница толщины;
// 0 = толщина только по содержимому. Фактическая толщина = max(иконка, текст) + 2*CARD_PAD_V.
const CARD_HEIGHT = 72;
// Вертикальный внутренний отступ карточки, px. Главный рычаг толщины.
const CARD_PAD_V = 10;
// Размер квадратной иконки категории, px.
const CARD_ICON = 44;
// Зазор между шапкой «Все траты» и строкой поиска: -8 убирает отступ шапки, 0 = как было.
const SEARCH_GAP = -15;
// Ширина каждой кнопки «Категории / Сумма / Дата», px.
const FILTER_WIDTH = 104;
// «Длина» (высота) каждой кнопки «Категории / Сумма / Дата», px (40–64).
const FILTER_HEIGHT = 40;
// Сколько ожидающих подтверждения трат добираем отдельным запросом при сбросе списка,
// чтобы старые pending не терялись на дальних страницах пагинации.
const PENDING_PROBE_LIMIT = 30;
// ───────────────────────────────────────────────────────────────────

// Неподтверждённые траты всегда наверху, внутри групп порядок сервера (по дате) сохраняется.
const orderRows = (list) => [
  ...list.filter((row) => row.status === 'pending'),
  ...list.filter((row) => row.status !== 'pending'),
];
const dedupe = (list) => [...new Map(list.map((row) => [row.id, row])).values()];

export default function TransactionsScreen() {
  const { height: windowHeight } = useWindowDimensions();
  const [search, setSearch] = useState(''), [query, setQuery] = useState('');
  const [filters, setFilters] = useState({}), [rows, setRows] = useState([]), [total, setTotal] = useState(0), [sum, setSum] = useState(0);
  const [categories, setCategories] = useState([]), [modal, setModal] = useState(''), [selected, setSelected] = useState(null);
  const [minimum, setMinimum] = useState(''), [maximum, setMaximum] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const request = useRef(0), controller = useRef(null), loading = useRef(false), offset = useRef(0), totalRef = useRef(0);
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  const params = useMemo(() => ({ q: query, ...filters }), [query, filters]);
  const pendingCount = rows.filter((row) => row.status === 'pending').length;
  const load = useCallback(async (reset = true) => {
    if (!reset && (loading.current || offset.current >= totalRef.current)) return;
    if (reset) {
      controller.current?.abort();
      offset.current = 0; totalRef.current = 0;
      setRows([]); setTotal(0); setSum(0);
    }
    const id = ++request.current;
    const abort = new AbortController(); controller.current = abort; loading.current = true; setBusy(true); setError('');
    try {
      const requestedSkip = reset ? 0 : offset.current;
      const page = await getTransactionPage({ ...params, limit: 30, skip: requestedSkip }, abort.signal);
      if (id !== request.current) return;
      setRows((previous) => orderRows(dedupe(reset ? page.items : [...previous, ...page.items])));
      offset.current = requestedSkip + page.items.length;
      totalRef.current = page.total;
      if (!page.items.length && offset.current < page.total) {
        setError('Не удалось загрузить следующую страницу. Обновите список.');
      }
      setTotal(page.total); setSum(page.total_amount);
      if (reset) {
        // Добираем ожидающие подтверждения отдельно: они могут быть старше первой страницы.
        // Если бэкенд не знает параметр status — вернётся обычная страница, слияние её не изменит.
        getTransactionPage({ ...params, status: 'pending', limit: PENDING_PROBE_LIMIT, skip: 0 }, abort.signal)
          .then((pendingPage) => {
            if (id !== request.current || !Array.isArray(pendingPage?.items)) return;
            setRows((previous) => orderRows(dedupe([...previous, ...pendingPage.items])));
          })
          .catch(() => {});
      }
    } catch (e) { if (id === request.current && e.code !== 'ERR_CANCELED') setError(errorMessage(e)); }
    finally { if (id === request.current) { setBusy(false); loading.current = false; } }
  }, [params]);
  useFocusEffect(useCallback(() => {
    load(); getCategories().then(setCategories).catch(() => {});
    const unsubscribe = subscribeChanges((type) => { if (type === 'data') load(); });
    return () => { request.current++; controller.current?.abort(); loading.current = false; unsubscribe(); };
  }, [load]));
  const confirm = async (row) => {
    try {
      await updateTransaction(row.id, { status: 'confirmed' });
      setRows((previous) => orderRows(previous.map((item) => item.id === row.id ? { ...item, status: 'confirmed' } : item)));
      showToast('success', 'Трата подтверждена');
    } catch (e) { showToast('error', errorMessage(e)); }
  };
  const remove = async () => {
    try {
      await deleteTransaction(selected.id);
      setRows((previous) => previous.filter((item) => item.id !== selected.id));
      setTotal((value) => Math.max(0, value - 1));
      setSum((value) => Math.max(0, value - Number(selected.amount || 0)));
      setModal(''); setSelected(null);
    } catch (e) { setError(errorMessage(e)); }
  };
  const change = (key, value) => setFilters((previous) => { const next = { ...previous }; if (value == null || value === '' || (Array.isArray(value) && !value.length)) delete next[key]; else next[key] = value; return next; });
  const applyAmount = () => {
    const min = minimum.replace(',', '.'), max = maximum.replace(',', '.');
    if ((min && (!/^\d+(\.\d{1,2})?$/.test(min))) || (max && !/^\d+(\.\d{1,2})?$/.test(max)) || (min && max && Number(min) > Number(max))) { setError('Проверьте диапазон суммы'); return; }
    setFilters((previous) => ({ ...previous, min_amount: min || undefined, max_amount: max || undefined })); setModal('');
  };
  const preset = (type) => {
    const now = new Date(), start = new Date(now);
    if (type === 'week') start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    if (type === 'month') start.setDate(1);
    if (type === 'year') { start.setMonth(0, 1); }
    setFilters((previous) => ({ ...previous, date_from: formatDay(start), date_to: formatDay(now) })); setModal('');
  };
  const exportCsv = async (all = false) => { try { await exportTransactions(all ? {} : params); } catch (e) { showToast('error', errorMessage(e)); } };
  return <Page style={{ minHeight: 0 }}><Header title="Все траты" onBack={() => router.back()} action={<IconButton name="download-outline" label="Экспорт CSV" onPress={() => setModal('export')} />} />
    <View style={[s.row, s.card, { paddingVertical: 0, marginTop: SEARCH_GAP }]}><Ionicons name="search" size={22} color={colors.textMuted} />
      <TextInput value={search} onChangeText={setSearch} placeholder="Поиск по описанию" placeholderTextColor={colors.textMuted} style={[t.body, { flex: 1, minHeight: 52 }]} accessibilityLabel="Поиск по описанию" />
      {search ? <IconButton name="close" label="Очистить поиск" onPress={() => setSearch('')} /> : null}
    </View>
    <View style={[s.row, { marginBottom: 8, justifyContent: 'center' }]}>{[['categories','Категории'],['amount','Сумма'],['date','Дата']].map(([key,title]) => <Button key={key} title={title} onPress={() => { setError(''); setModal(key); }} secondary style={{ width: FILTER_WIDTH }} buttonStyle={{ height: FILTER_HEIGHT, minHeight: FILTER_HEIGHT, paddingVertical: 0 }} />)}</View>
    <View style={[s.row, { flexWrap: 'wrap', marginBottom: 8 }]}>
      {Object.entries(filters).filter(([, value]) => value != null && value !== '').map(([key, value]) => <Pressable key={key} onPress={() => change(key, null)} style={{ minHeight: 44, borderRadius: 22, padding: 10, backgroundColor: colors.lavenderSoft }}>
        <Text style={t.caption}>{({ category_ids: 'Категории', min_amount: 'От', max_amount: 'До', date_from: 'С', date_to: 'По' })[key]} {Array.isArray(value) ? value.length : value} × </Text>
      </Pressable>)}
      {(search || Object.keys(filters).length > 0) && <Pressable onPress={() => { setFilters({}); setSearch(''); setMinimum(''); setMaximum(''); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[t.caption, { color: colors.lavenderDark }]}>Сбросить всё</Text></Pressable>}
    </View>
    <Text style={[t.caption, { marginBottom: 8 }]}>Найдено расходов — {total} · Показано {rows.length}{pendingCount ? ` · Ожидают подтверждения — ${pendingCount}` : ''}</Text><ErrorText message={error} />
    <View style={{ flex: 1, flexBasis: 0, minHeight: 0, height: 0 }}>
      {Platform.OS === 'web' ? (
        <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingBottom: 8 }}
          keyboardShouldPersistTaps="handled" scrollEventThrottle={100}
          onScroll={({ nativeEvent }) => {
            const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
            if (!error && rows.length < total && contentSize.height - contentOffset.y - layoutMeasurement.height < 160) load(false);
          }}>
          {rows.map((row) => <TransactionCard key={row.id} transaction={row} onConfirm={confirm}
            cardHeight={CARD_HEIGHT} cardPadding={CARD_PAD_V} cardIcon={CARD_ICON}
            onLongPress={(item) => { setSelected(item); setModal('actions'); }} />)}
          {!busy && !rows.length && <View style={{ alignItems: 'center', padding: 30 }}><Ionicons name="search-outline" size={56} color={colors.textMuted} /><Text style={[t.body, { textAlign: 'center', marginTop: 16 }]}>Ничего не найдено, измените фильтры</Text></View>}
        </ScrollView>
      ) : (
        <FlatList style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingBottom: 8 }}
          removeClippedSubviews={false} data={rows} keyExtractor={(row) => row.id} refreshing={busy} onRefresh={() => load()} onEndReachedThreshold={.4}
          onEndReached={() => { if (!error && rows.length < total) load(false); }}
          renderItem={({ item }) => <TransactionCard transaction={item} onConfirm={confirm}
            cardHeight={CARD_HEIGHT} cardPadding={CARD_PAD_V} cardIcon={CARD_ICON}
            onLongPress={(row) => { setSelected(row); setModal('actions'); }} />}
          ListEmptyComponent={!busy ? <View style={{ alignItems: 'center', padding: 30 }}><Ionicons name="search-outline" size={56} color={colors.textMuted} /><Text style={[t.body, { textAlign: 'center', marginTop: 16 }]}>Ничего не найдено, измените фильтры</Text></View> : null} />
      )}
    </View>
    {busy ? <ActivityIndicator color={colors.lavenderDark} style={{ marginVertical: 8 }} /> : null}
    <View style={[s.row, { justifyContent: 'space-between', paddingVertical: 16 }]}><Text style={t.body}>Итого по выборке</Text><Text style={t.amount}>{money(sum)}</Text></View>
    <Sheet visible={modal === 'categories'} title="Категории" onClose={() => setModal('')} centered
      bodyStyle={{ maxHeight: Math.max(0, Math.min(windowHeight * 0.55, windowHeight * 0.9 - 180)), flexShrink: 1, minHeight: 0 }}
      footer={<Button title="Показать" onPress={() => setModal('')} />}>{categories.map((c) => {
        const active = (filters.category_ids || []).includes(c.id);
        return <Pressable key={c.id} onPress={() => change('category_ids', active ? filters.category_ids.filter((id) => id !== c.id) : [...(filters.category_ids || []), c.id])}
          style={[s.row, { minHeight: 52 }]} accessibilityRole="checkbox" accessibilityState={{ checked: active }}>
          <Ionicons name={active ? 'checkbox' : 'square-outline'} size={24} color={colors.lavenderDark} /><Ionicons name={resolveCategoryIcon(c.icon)} size={20} color={c.color || colors.lavenderDark} /><Text style={[t.body, { flex: 1 }]}>{c.name}</Text>
        </Pressable>;
      })}</Sheet>
    <Sheet visible={modal === 'amount'} title="Сумма" onClose={() => setModal('')} centered><Field label="От" value={minimum} onChangeText={setMinimum} keyboardType="decimal-pad" /><Field label="До" value={maximum} onChangeText={setMaximum} keyboardType="decimal-pad" /><ErrorText message={error} /><Button title="Показать" onPress={applyAmount} /></Sheet>
    <Sheet visible={modal === 'date'} title="Период" onClose={() => setModal('')} centered>{[['week','Неделя'],['month','Месяц'],['year','Год']].map(([key,title]) => <Button key={key} title={title} secondary onPress={() => preset(key)} style={{ marginBottom: 8 }} />)}<Button title="Свой период" onPress={() => setModal('calendar')} /></Sheet>
    <CalendarRange visible={modal === 'calendar'} onClose={() => setModal('')} initialFrom={filters.date_from} initialTo={filters.date_to} onApply={(date_from,date_to) => { setFilters((p) => ({ ...p, date_from, date_to })); setModal(''); }} />
    <Sheet visible={modal === 'actions'} title={selected?.description || 'Расход'} onClose={() => setModal('')} centered><Button title="Редактировать" onPress={() => { setModal(''); router.push({ pathname: '/edit-expense', params: { id: selected.id } }); }} /><Button title="Удалить" danger onPress={() => setModal('delete')} style={{ marginTop: 12 }} /></Sheet>
    <Confirm visible={modal === 'delete'} title="Удалить трату?" message={selected?.description || ''} onCancel={() => setModal('')} onConfirm={remove} confirmTitle="Удалить" />
    <Sheet visible={modal === 'export'} title="Экспорт CSV" onClose={() => setModal('')} centered><Button title="Текущая выборка" onPress={() => exportCsv()} /><Button title="Вся история" onPress={() => exportCsv(true)} secondary style={{ marginTop: 12 }} /></Sheet>
  </Page>;
}