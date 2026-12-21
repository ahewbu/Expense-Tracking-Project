import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Orbs from './Orbs';
import { useReducedMotion } from './ui';
import { colors, radii, text as t } from '../theme/theme';

const ROTATION_MS = 6000;
const FADE_MS = 250;

// Склеиваем числа и валюту неразрывными пробелами, чтобы RN не переносил их по частям
const fixNumbers = (str) => (str || '')
  .replace(/(\d)[\s\u00A0\u202F\u2009](\d)/g, '$1\u00A0$2')
  .replace(/(\d)[\s\u00A0\u202F\u2009](₽|руб.?|р.?)/gi, '$1\u00A0$2');

// A new set of observations starts on the first page. Identical API responses
// retain the current page and do not restart the rotation.
export default function InsightCard({ patterns = [], fallbackText, status, onPress, loading = false, height, maxLines = 4 }) {
  const items = Array.isArray(patterns)
    ? [...new Set(patterns.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean))]
    : [];
  if (!items.length) {
    items.push(fallbackText || (loading
      ? 'Анализируем ваши расходы...'
      : status === 'unavailable'
        ? 'Рекомендации ИИ временно недоступны'
        : 'Начни добавлять траты — ИИ проанализирует их'));
  }
  return <RotatingInsights key={JSON.stringify(items)} items={items} onPress={onPress} height={height} maxLines={maxLines} />;
}

function RotatingInsights({ items, onPress, height, maxLines }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [revision, setRevision] = useState(0);
  const current = useRef(0);
  const opacity = useRef(new Animated.Value(1)).current;
  const timer = useRef(null);
  const transitionId = useRef(0);
  const count = items.length;

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const stopTransition = useCallback(() => {
    // Invalidate callbacks before stopping an animation, including on unmount.
    transitionId.current += 1;
    opacity.stopAnimation();
  }, [opacity]);

  const select = useCallback((next) => {
    if (next < 0 || next >= count) return;
    clearTimer();
    stopTransition();
    const id = transitionId.current;
    const commit = () => {
      if (id !== transitionId.current) return;
      current.current = next;
      setIndex(next);
      setRevision((value) => value + 1);
    };
    if (reduced || next === current.current) {
      opacity.setValue(1);
      commit();
      return;
    }
    const timing = (toValue) => Animated.timing(opacity, {
      toValue,
      duration: FADE_MS,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    timing(0).start(({ finished }) => {
      if (!finished || id !== transitionId.current) return;
      commit();
      timing(1).start();
    });
  }, [clearTimer, count, opacity, reduced, stopTransition]);

  useEffect(() => {
    if (count > 1 && !reduced) {
      timer.current = setTimeout(() => select((current.current + 1) % count), ROTATION_MS);
    }
    return clearTimer;
  }, [count, reduced, index, revision, select, clearTimer]);

  useEffect(() => {
    if (reduced) {
      stopTransition();
      opacity.setValue(1);
    }
    return stopTransition;
  }, [opacity, reduced, stopTransition]);

  return (
    <Orbs style={[styles.card, { height }]} orbColors={[colors.lavender, colors.lavenderDeep, colors.violet]} orbOpacity={.15}>
      {/* Separate press targets: choosing a dot must not open the full analysis. */}
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Открыть AI-анализ" style={styles.open}>
        <View style={styles.header}>
          <Ionicons name="sparkles" size={18} color={colors.white} />
          <Text style={styles.label}>AI INSIGHT</Text>
          <View style={styles.spacer} />
          <Ionicons name="chevron-forward" size={20} color={colors.white} />
        </View>
        <Animated.View style={[styles.message, { opacity }]}>
          <Text style={styles.text} numberOfLines={Math.min(maxLines, 4)}>{items[index]}</Text>
        </Animated.View>
      </Pressable>
      {count > 1 && (
        <View style={styles.dots}>
          {items.map((_, idx) => (
            <Pressable key={idx} onPress={() => select(idx)} accessibilityRole="button"
              accessibilityLabel={`Инсайт ${idx + 1} из ${count}`}
              accessibilityState={{ selected: idx === index }} style={styles.dotButton}>
              <View style={[styles.dot, idx === index && styles.dotActive]} />
            </Pressable>
          ))}
        </View>
      )}
    </Orbs>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.card,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  open: { minHeight: 44 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  label: { ...t.label, color: colors.white, fontSize: 11, lineHeight: 15, includeFontPadding: false, letterSpacing: 1.6 },
  spacer: { flex: 1 },
  message: { justifyContent: 'center' },
  text: { ...t.body, color: colors.white, includeFontPadding: false },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  dotButton: { minWidth: 36, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.white, opacity: 0.45 },
  dotActive: { width: 20, opacity: 1 },
});