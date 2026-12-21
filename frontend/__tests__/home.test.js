import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import HomeScreen from '../src/app/(tabs)/index';
import { useOffline } from '../src/components/OfflineProvider';
import { getTransactionPage } from '../src/api/transactions';

jest.mock('expo-router', () => ({ router: {}, useFocusEffect: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => '4') }));
jest.mock('../src/api/auth', () => ({ getMe: jest.fn(async () => ({ id: 'user', full_name: 'Полина' })) }));
jest.mock('../src/api/transactions', () => ({
  getTransactionPage: jest.fn(),
  getInsightsSnapshot: jest.fn(async () => ({})),
  errorMessage: (error) => error.message,
}));
jest.mock('../src/components/OfflineProvider', () => ({ useOffline: jest.fn() }));
jest.mock('../src/components/AddExpenseModal', () => () => null);
jest.mock('../src/components/InsightCard', () => () => null);
jest.mock('../src/components/InsightsModal', () => () => null);

const page = { items: [{
  id: 'expense',
  description: 'Кофе',
  amount: 230,
  status: 'confirmed',
  transaction_date: '2026-12-16T12:00:00Z',
}] };

beforeEach(() => {
  useOffline.mockReturnValue({ online: true, rows: [] });
  getTransactionPage.mockReset();
  getTransactionPage.mockResolvedValue(page);
});

test('loads recent expenses on mount before any tab focus callback', async () => {
  const ui = await render(<HomeScreen />);
  await fireEvent(ui.getByTestId('recent-expenses-list'), 'layout', { nativeEvent: { layout: { height: 190 } } });

  expect(await ui.findByText('Кофе')).toBeTruthy();
  expect(getTransactionPage).toHaveBeenCalledTimes(1);
  expect(getTransactionPage).toHaveBeenCalledWith({ limit: 3 });
  expect(ui.queryByText('Все')).toBeNull();
  expect(ui.getByLabelText('Все траты')).toBeTruthy();
});

test('offers a retry instead of showing an empty history when the first request fails', async () => {
  getTransactionPage.mockRejectedValueOnce(new Error('Ошибка загрузки'));
  const ui = await render(<HomeScreen />);
  expect(await ui.findByText('Ошибка загрузки')).toBeTruthy();
  expect(ui.queryByText('Пока расходов нет')).toBeNull();

  await fireEvent(ui.getByTestId('recent-expenses-list'), 'layout', { nativeEvent: { layout: { height: 190 } } });
  await fireEvent.press(ui.getByLabelText('Ошибка загрузки. Повторить загрузку'));
  expect(await ui.findByText('Кофе')).toBeTruthy();
});

test('opens the queue and allows retry after connectivity returns', async () => {
  const retry = jest.fn().mockResolvedValue();
  const rows = [{ client_operation_id: 'queued', text: 'Чай 100', error: 'Сервер недоступен' }];
  useOffline.mockReturnValue({ online: false, rows, retry });
  const ui = await render(<HomeScreen />);
  await fireEvent.press(ui.getByLabelText('Нет подключения'));
  expect(ui.queryByLabelText('Повторить синхронизацию')).toBeNull();

  useOffline.mockReturnValue({ online: true, rows, retry });
  await ui.rerender(<HomeScreen />);
  await fireEvent.press(ui.getByLabelText('Закрыть'));
  await fireEvent.press(ui.getByLabelText('Траты в очереди'));
  expect(ui.getByText('Чай 100')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('Повторить синхронизацию'));
  expect(retry).toHaveBeenCalledTimes(1);
});
