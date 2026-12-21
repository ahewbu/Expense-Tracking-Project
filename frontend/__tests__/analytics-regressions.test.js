import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import ExpenseTrend from '../src/components/ExpenseTrend';
import { resolveCategoryIcon } from '../src/theme/categoryIcon';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: {
    glyphMap: require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'),
  },
}));

test.each([
  ['🛒', 'cart'], ['🍽️', 'fast-food'], ['📦', 'cube-outline'], ['bicycle', 'bicycle'],
  ['old-unknown-icon', 'cube-outline'], ['constructor', 'cube-outline'], [null, 'cube-outline'],
])('resolves category icon %s', (value, expected) => {
  expect(resolveCategoryIcon(value)).toBe(expected);
});

test('changing to a shorter period after selecting a bar keeps the chart usable', async () => {
  const series = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    total: i + 1,
  }));
  const ui = await render(<ExpenseTrend series={series} />);
  await fireEvent.press(ui.getByLabelText(/^21\.11:/));
  await ui.rerender(<ExpenseTrend series={series.slice(0, 7)} />);
  expect(ui.getByLabelText(/^07\.11:/)).toBeTruthy();

  await ui.rerender(<ExpenseTrend monthly series={[{ date: '2026-03-01', total: 250 }]} />);
  expect(ui.getByLabelText(/март 2026/i)).toBeTruthy();
});
