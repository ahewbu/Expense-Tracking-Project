import { router, useLocalSearchParams } from 'expo-router';
import { Page, Header } from '../components/ui';
import AddExpenseModal from '../components/AddExpenseModal';

// Старые ссылки используют тот же конвейер и правила подтверждения, что главный экран.
export default function ConfirmScreen() {
  const params = useLocalSearchParams();
  const value = params.text || params.description || '';
  const text = typeof value === 'string' ? value : value[0] || '';
  const close = () => router.replace('/(tabs)');
  return <Page><Header title="Новая трата" onBack={close} />
    <AddExpenseModal visible initialText={text} onClose={close} />
  </Page>;
}
