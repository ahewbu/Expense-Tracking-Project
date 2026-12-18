import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { gradients, shadows, colors } from '../theme/theme';
export default function VoiceRecordButton({ onStart, buttonRef }) {
  return <Pressable ref={buttonRef} accessibilityLabel="Записать расход голосом" accessibilityRole="button"
    onPress={() => { onStart?.(); router.push('/record'); }} style={{ alignSelf: 'center', marginTop: -25 }}>
    <LinearGradient colors={gradients.accent} style={[shadows.float, { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' }]}>
      <Ionicons name="mic" size={36} color={colors.white} />
    </LinearGradient>
  </Pressable>;
}
