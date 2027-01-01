import { useColorScheme } from 'react-native';

export const lightColors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  text: '#0a0a0a',
  muted: '#6b6b6b',
  border: '#e5e5e5',
  accent: '#0a0a0a',
  onAccent: '#ffffff',
  danger: '#b00020',
};

export const darkColors = {
  background: '#0a0a0a',
  surface: '#1a1a1a',
  text: '#ffffff',
  muted: '#a3a3a3',
  border: '#2a2a2a',
  accent: '#ffffff',
  onAccent: '#0a0a0a',
  danger: '#ff6b6b',
};

export type Colors = typeof lightColors;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? darkColors : lightColors;
}

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = { sm: 10, md: 16, lg: 24 };
