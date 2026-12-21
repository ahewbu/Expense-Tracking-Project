import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../theme/categoryIcon';
import { Button, IconButton, money, useReducedMotion } from './ui';
import Orbs from './Orbs';
import { colors, text as t } from '../theme/theme';

const PAGES = [0, 1, 2];
const PAGE_LABELS = ['Финансовое здоровье', 'Сводка и категории', 'Рекомендации и экономия'];

function pageFromOffset(offset, pageWidth) {
  if (!Number.isFinite(offset) || !Number.isFinite(pageWidth) || pageWidth <= 0) return null;
  return Math.max(0, Math.min(PAGES.length - 1, Math.round(offset / pageWidth)));
}

export default function InsightsModal({ visible, onClose, data, loading = false, error = '', onRetry }) {
  const { width: windowWidth } = useWindowDimensions();
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const width = viewport.width || windowWidth;
  const [page, setPage] = useState(0);
  const pager = useRef(null);
  const x = useRef(new Animated.Value(0)).current;
  const heart = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!visible || reduced) return;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(heart, { toValue: 1.08, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(heart, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
    ]));
    animation.start(); return () => { animation.stop(); heart.setValue(1); };
  }, [visible, reduced]);

  useEffect(() => {
    if (visible) {
      setPage(0);
      x.setValue(0);
    }
  }, [visible, x]);

  const onViewportLayout = useCallback(({ nativeEvent: { layout } }) => {
    setViewport((previous) => previous.width === layout.width && previous.height === layout.height
      ? previous : { width: layout.width, height: layout.height });
  }, []);

  // Web scrolling (including a trackpad) need not emit a momentum-end event.
  // Use the actual horizontal offset on every platform, including scrollTo.
  const syncPage = useCallback(({ nativeEvent }) => {
    if (!visible) return;
    const next = pageFromOffset(nativeEvent.contentOffset?.x, nativeEvent.layoutMeasurement?.width || width);
    if (next !== null) setPage((previous) => previous === next ? previous : next);
  }, [visible, width]);

  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { x } } }],
    { useNativeDriver: Platform.OS !== 'web', listener: syncPage },
  ), [x, syncPage]);

  const selectPage = useCallback((next) => {
    if (!PAGES.includes(next) || width <= 0) return;
    const node = pager.current;
    const scroll = typeof node?.scrollTo === 'function' ? node : node?.getNode?.();
    scroll?.scrollTo({ x: next * width, y: 0, animated: !reduced });
  }, [width, reduced]);

  const recommendations = Array.isArray(data?.recommendations) ? data.recommendations : [];
  const stale = Boolean(data?.recommendations_stale);
  const ready = data?.ai_status === 'available' || stale;
  const generatedAt = data?.recommendations_generated_at ? new Date(data.recommendations_generated_at) : null;
  const generatedLabel = generatedAt && !Number.isNaN(generatedAt.getTime()) ? generatedAt.toLocaleString('ru-RU') : '';
  const emptyMessage = loading ? 'Анализируем расходы…' : error ? error : data?.ai_status === 'insufficient_data' ? 'Добавьте минимум три подтверждённых расхода на общую сумму от 1000 ₽.' : data?.ai_status === 'unavailable' ? 'Не удалось получить корректные рекомендации ИИ. Повторите анализ.' : data?.ai_status === 'not_generated' ? 'Рекомендации ещё не сформированы. Нажмите «Обновить анализ».' : !data ? 'Анализ ещё не загружен.' : 'За этот период не найдено обоснованных рекомендаций по экономии.';
  const white = { color: colors.white };
  const panel = { padding: 20, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', marginBottom: 16 };

  return <Modal visible={visible} animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
    <Orbs style={{ flex: 1 }} scrollX={x} orbColors={[colors.lavender, colors.lavenderDeep, colors.violet]} orbOpacity={.2}>
      <SafeAreaView style={{ flex: 1, minHeight: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, flexShrink: 0 }}>
          <Ionicons name="sparkles" color={colors.white} size={20} />
          <Text style={[t.body, white, { flex: 1, textAlign: 'center', letterSpacing: 1 }]}>AI-анализ</Text>
          <IconButton name="close" label="Закрыть AI-анализ" color={colors.white} onPress={onClose} />
        </View>
        {!!error && !!data && <Text style={[t.caption, white, { paddingHorizontal: 24, paddingVertical: 8 }]}>{error} Показаны последние доступные данные.</Text>}
        <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }} onLayout={onViewportLayout}>
          <Animated.ScrollView ref={pager} horizontal pagingEnabled key={visible ? 'open' : 'closed'}
            style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ alignItems: 'stretch' }}
            showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
            onScroll={onScroll} onMomentumScrollEnd={syncPage}>
            {PAGES.map((slide) => <ScrollView key={slide} nestedScrollEnabled
              style={{ width, height: viewport.height || '100%', flexGrow: 0, flexShrink: 0, minHeight: 0 }}
              contentContainerStyle={{ padding: 24, paddingBottom: 40, flexGrow: 1 }}>
              {slide === 0 && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Animated.View style={{ transform: [{ scale: heart }], marginBottom: 30 }}><Ionicons name="heart" size={150} color={colors.white} /></Animated.View>
                <Text style={[t.h1, white, { textAlign: 'center', marginBottom: 16 }]}>{data?.financial_health?.label || (loading ? 'Загружаем анализ' : error ? 'Анализ недоступен' : 'Недостаточно данных')}</Text>
                <Text style={[t.body, white, { textAlign: 'center' }]}>{data?.financial_health?.explanation || error || 'Начни добавлять траты — ИИ проанализирует их'}</Text>
                {!!error && <Button title="Повторить загрузку" onPress={onRetry} loading={loading} style={{ marginTop: 24 }} />}
                {data?.ai_status === 'unavailable' && <Text style={[t.body, white, { marginTop: 20 }]}>Рекомендации временно недоступны.</Text>}
              </View>}
              {slide === 1 && <>
                <View style={panel}><Text style={[t.h2, white]}>Сводка за период</Text>
                  <Text style={[t.caption, white, { marginVertical: 12 }]}>{data ? data.period.from_date + ' — ' + data.period.to_date : 'Период не загружен'}</Text>
                  <Text style={[t.h1, white]}>{data ? money(data.summary.total) : '—'}</Text>
                  <Text style={[t.body, white, { marginTop: 12 }]}>Расходов — {data ? data.summary.transactions_count : '—'}</Text>
                  <Text style={[t.body, white]}>Средняя сумма — {data ? money(data.summary.average_check) : '—'}</Text>
                </View>
                <Text style={[t.h2, white, { marginBottom: 16 }]}>Топ категорий</Text>
                {(data?.top_categories || []).map((category) => <View key={category.name} style={panel}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Ionicons name={resolveCategoryIcon(category.icon)} size={22} color={colors.white} />
                    <Text style={[t.body, white, { flex: 1 }]}>{category.name}</Text><Text style={[t.body, white]}>{Number(category.percentage || 0).toFixed(1)}%</Text></View>
                  <Text style={[t.amount, white, { marginVertical: 8 }]}>{money(category.total)}</Text>
                  <View style={{ height: 5, borderRadius: 5, backgroundColor: 'rgba(255,255,255,.2)' }}><View style={{ width: Math.max(0, Math.min(100, Number(category.percentage) || 0)) + '%', height: 5, borderRadius: 5, backgroundColor: category.color || colors.olive }} /></View>
                </View>)}
              </>}
              {slide === 2 && <>
                {stale && <View style={panel} accessibilityLiveRegion="polite">
                  <Text style={[t.body, white]}>Рекомендации не обновлены. Ниже показан предыдущий анализ{generatedLabel ? ` от ${generatedLabel}` : ''}. Суммы могут отличаться от актуальных расходов.</Text>
                </View>}
                {loading && <Text style={[t.caption, white, { marginTop: 12 }]}>Обновляем рекомендации…</Text>}
                <Text style={[t.h2, white, { marginTop: 24 }]}>Потенциал экономии</Text>
                <Text style={{ ...t.h1, fontSize: 44, color: colors.olive, marginVertical: 24 }}>{ready && recommendations.length ? 'до ' + money(data.savings_potential?.total) : '—'}</Text>
                <Text style={[t.body, white, { marginBottom: 24 }]}>{stale ? 'По данным предыдущего анализа' : 'За выбранный период'}</Text>
                <Text style={[t.h2, white, { marginBottom: 16 }]}>Рекомендации по оптимизации</Text>
                {ready && recommendations.map((rec) => <View key={rec.category} style={panel}>
                  <Ionicons name="bulb-outline" size={24} color={colors.olive} /><Text style={[t.h2, white, { marginTop: 8 }]}>{rec.category}</Text><Text style={[t.body, white, { marginVertical: 12 }]}>{rec.text}</Text>
                  <Text style={[t.caption, white]}>{stale ? 'Траты на момент анализа' : 'Текущие траты'} — {money(rec.current)}</Text>
                  <Text style={[t.caption, white, { marginBottom: 8 }]}>Ориентир — {money(rec.suggested)}</Text>
                  <Text style={[t.amount, { color: colors.olive }]}>Возможная экономия — {money(rec.savings)}</Text>
                </View>)}
                {(!ready || !recommendations.length) && <Text style={[t.body, white]}>{emptyMessage}</Text>}
                {ready && recommendations.length > 0 && <Text style={[t.caption, white]}>Оценка при сокращении необязательной части расходов на 15% за аналогичный период. Это не гарантированная экономия.</Text>}
                {Boolean(onRetry) && <Button title="Обновить анализ" onPress={onRetry} loading={loading} style={{ marginTop: 24 }} />}
              </>}
            </ScrollView>)}
          </Animated.ScrollView>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 8, flexShrink: 0 }}>
          {PAGES.map((i) => <Pressable key={i} onPress={() => selectPage(i)} accessibilityRole="button"
            accessibilityLabel={`${PAGE_LABELS[i]}, слайд ${i + 1} из ${PAGES.length}`}
            accessibilityState={{ selected: page === i }}
            style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: page === i ? 24 : 8, height: 8, borderRadius: 4, backgroundColor: colors.white, opacity: page === i ? 1 : .4 }} />
          </Pressable>)}
        </View>
      </SafeAreaView>
    </Orbs>
  </Modal>;
}