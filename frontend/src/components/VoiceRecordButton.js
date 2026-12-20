import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { gradients, shadows, colors } from '../theme/theme';

// ─── НАСТРОЙКИ КНОПКИ ЗАПИСИ ГОЛОСОМ ───────────────────────────────
// Общий размер кнопки (ширина и высота), px. Было 60.
const BUTTON_SIZE = 80;
// Размер иконки микрофона внутри, px. Было 30.
const ICON_SIZE = 36;
// Насколько кнопка наезжает на блок «Последние траты» сверху, px.
const OVERLAP = 0;
// ───────────────────────────────────────────────────────────────────

export default function VoiceRecordButton({ onStart, buttonRef }) {
  return (
    <Pressable
      ref={buttonRef}
      accessibilityLabel="Записать расход голосом"
      accessibilityRole="button"
      onPress={() => { onStart?.(); router.push('/record'); }}
      style={{ alignSelf: 'center', marginTop: -OVERLAP }}
    >
      <LinearGradient
        colors={gradients.accent}
        style={[shadows.float, { 
          width: BUTTON_SIZE, 
          height: BUTTON_SIZE, 
          borderRadius: BUTTON_SIZE / 2, 
          alignItems: 'center', 
          justifyContent: 'center' 
        }]}
      >
        <Ionicons name="mic" size={ICON_SIZE} color={colors.white} />
      </LinearGradient>
    </Pressable>
  );
}