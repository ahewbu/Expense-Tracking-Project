import { View, Pressable, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../theme/categoryIcon';
import { colors, text as t } from '../theme/theme';
export const ICONS = ['cart','fast-food','car','home','wifi','medkit','shield-checkmark','game-controller','shirt','sparkles','laptop','hammer','school','airplane','bicycle','gift','happy','paw','card','cube-outline','cafe','restaurant','bus','train','fitness','musical-notes','film','book','briefcase','heart','star','flash','leaf','water','pizza'];
export const PALETTE = ['#10B981','#F59E0B','#3B82F6','#8B5CF6','#06B6D4','#EF4444','#EC4899','#F97316','#64748B','#14B8A6','#84CC16','#DDA0DD','#E17055','#FDCB6E','#55EFC4','#00B894','#E84393','#FAB1A0','#FF7675','#6C5CE7'];
export default function CategoryPicker({ icon, color, onIcon, onColor }) {
  return <View>
    <View style={{ alignSelf: 'center', width: 80, height: 80, backgroundColor: color + '22', borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
      <Ionicons name={resolveCategoryIcon(icon)} color={color} size={36} />
    </View>
    <Text style={t.label}>Иконка</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 12 }}>
      {ICONS.map((name) => <Pressable key={name} onPress={() => onIcon(name)} accessibilityLabel={'Иконка ' + name} accessibilityState={{ selected: icon === name }}
        style={{ width: '20%', minHeight: 60, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: icon === name ? color + '22' : colors.surfaceMuted }}>
          <Ionicons name={name} size={24} color={icon === name ? color : colors.textMuted} />
        </View></Pressable>)}
    </View>
    <Text style={t.label}>Цвет</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 12 }}>
      {PALETTE.map((value) => <Pressable key={value} onPress={() => onColor(value)} accessibilityLabel={'Цвет ' + value} accessibilityState={{ selected: color === value }}
        style={{ width: '20%', minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: value, borderWidth: color === value ? 2 : 0,
          borderColor: colors.text, transform: [{ scale: color === value ? 1.1 : 1 }], alignItems: 'center', justifyContent: 'center' }}>
          {color === value && <Ionicons name="checkmark" size={20} color={colors.white} />}
        </View></Pressable>)}
    </View>
  </View>;
}
