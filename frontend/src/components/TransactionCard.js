import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../theme/categoryIcon';
import { colors, gradients, text as t } from '../theme/theme';
import { formatTransactionDate } from '../utils/date';
import { money, useReducedMotion } from './ui';

// ─── НАСТРОЙКИ ТЕКСТА КАРТОЧКИ ТРАТЫ ───────────────────────────────
// Размер текста названия траты (px). Глобальный дефолт: theme.js → text.body.fontSize.
const TITLE_FONT_SIZE = 15;
// Межстрочный интервал названия (px). Глобальный дефолт: theme.js → text.body.lineHeight.
const TITLE_LINE_HEIGHT = 26;
// Размер текста суммы траты (px). Глобальный дефолт: theme.js → text.amount.fontSize.
const AMOUNT_FONT_SIZE = 14;
// Подъём строки «название + сумма» внутри текстового блока (px).
const TITLE_OFFSET = -5;
// ───────────────────────────────────────────────────────────────────

// Толщина карточки = max(высота иконки, высота текста) + 2 * cardPadding.
// cardHeight — нижняя граница толщины (0 = без принудительного минимума).
// Иконка и текстовый блок центрируются по меньшей стороне карточки.
export default function TransactionCard({ transaction: row, onConfirm, onLongPress, checkRef, cardRef, compactHeight, cardHeight, cardPadding, cardIcon }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);
  const firstTap = useRef(0);
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!row) return null;
  const pending = row.status === 'pending';
  const color = /^#[0-9a-f]{6}$/i.test(row.category_color || '') ? row.category_color : colors.lavenderDark;
  const icon = resolveCategoryIcon(row.category_icon);
  const padV = compactHeight ? 5 : (cardPadding === undefined ? 12 : cardPadding);
  const padH = compactHeight ? 5 : 12;
  const badge = compactHeight ? 44 : (cardIcon === undefined ? 44 : cardIcon);
  const minH = compactHeight || (cardHeight === undefined ? 84 : cardHeight);
  const tap = async () => {
    if (busy) return;
    if (armed && Date.now() - firstTap.current < 1000) {
      clearTimeout(timer.current); setArmed(false); setBusy(true);
      try { await onConfirm?.(row); } finally { setBusy(false); }
    } else {
      firstTap.current = Date.now(); setArmed(true);
      clearTimeout(timer.current); timer.current = setTimeout(() => setArmed(false), 1000);
    }
  };
  return (
    <Animated.View ref={cardRef} style={{ transform: [{ scale }], marginBottom: compactHeight ? 0 : 8 }}>
      <Pressable
        accessible={false}
        accessibilityLabel={(row.description || 'Расход') + ', ' + money(row.amount)}
        onLongPress={() => { clearTimeout(timer.current); setArmed(false); firstTap.current = 0; onLongPress?.(row); }}
        delayLongPress={500}
        onPressIn={() => Animated.timing(scale, { toValue: .98, duration: reduced ? 0 : 150, useNativeDriver: true }).start()}
        onPressOut={() => Animated.timing(scale, { toValue: 1, duration: reduced ? 0 : 150, useNativeDriver: true }).start()}
        style={{
          flexDirection: 'row', alignItems: 'center',
          paddingHorizontal: padH, paddingVertical: padV,
          gap: compactHeight ? 8 : 12,
          minHeight: minH, borderRadius: compactHeight ? 14 : 20,
          backgroundColor: armed ? colors.lavenderSoft : colors.white,
        }}
      >
        <View ref={checkRef} collapsable={false}>
          {pending ? (
            <Pressable accessibilityRole="button"
              accessibilityLabel={armed ? 'Нажмите ещё раз для подтверждения' : 'Подтвердить расход двойным нажатием'}
              onPress={tap} disabled={busy}>
              <LinearGradient colors={gradients.pending} style={{ width: badge, height: badge, borderRadius: 14, alignItems: 'center', justifyContent: 'center', transform: [{ scale: armed ? 1.08 : 1 }] }}>
                <Ionicons name={busy ? 'hourglass-outline' : 'checkmark'} size={Math.round(badge * 0.55)} color={colors.white} />
              </LinearGradient>
            </Pressable>
          ) : (
            <View style={{ width: badge, height: badge, borderRadius: 14, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={icon} size={Math.round(badge * 0.45)} color={color} />
            </View>
          )}
        </View>
        <View style={{ flex: 1 }}>
          {/* Название и сумма в одной строке */}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: TITLE_OFFSET }}>
            <Text
              style={[t.body, { fontFamily: 'Ubuntu_500Medium', flex: 1, fontSize: TITLE_FONT_SIZE, lineHeight: TITLE_LINE_HEIGHT }]}
              numberOfLines={1}
            >
              {row.description || 'Без описания'}
            </Text>
            <Text style={[t.amount, { flexShrink: 0, fontSize: AMOUNT_FONT_SIZE }]} numberOfLines={1}>
              {money(row.amount)}
            </Text>
          </View>
          <Text style={t.caption} numberOfLines={1}>
            {compactHeight && armed
              ? 'Нажми ещё раз'
              : (row.category_name || 'Прочее') + ' · ' + formatTransactionDate(row.transaction_date)}
          </Text>
          {pending && !compactHeight && (
            <Text style={[t.caption, { color: colors.lavenderDark }]}>{armed ? 'Нажми ещё раз' : 'Нажми дважды для подтверждения'}</Text>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}