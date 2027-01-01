import { useColorScheme } from 'react-native';

// LEVELD palette: "Deep Sea"
//   #0D1B2A deepest navy · #1B263B navy · #415A77 steel blue
//   #778DA9 mist blue     · #E0E1DD pale
// Light mode rests on the pale tone with white surfaces; dark mode rests
// on the deepest navy with navy surfaces. Text/muted pairings keep at
// least ~4.5:1 contrast on both background and surface in each mode
// (dark muted is a lightened tint of #778DA9, which alone is 4.45:1 on
// the navy surface).
export const palette = {
  deep: '#0D1B2A',
  navy: '#1B263B',
  steel: '#415A77',
  mist: '#778DA9',
  pale: '#E0E1DD',
} as const;

export const lightColors = {
  background: palette.pale,
  surface: '#ffffff',
  text: palette.deep,
  muted: palette.steel,
  border: '#b9c2cc',
  accent: palette.navy,
  onAccent: palette.pale,
  // Secondary accent for progress fills and small indicators.
  accentSoft: palette.steel,
  danger: '#b00020',
};

export const darkColors = {
  background: palette.deep,
  surface: palette.navy,
  text: palette.pale,
  muted: '#8aa0b8',
  border: '#33475f',
  accent: palette.mist,
  onAccent: palette.deep,
  accentSoft: palette.mist,
  danger: '#ff8a8a',
};

export type Colors = Record<keyof typeof lightColors, string>;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? darkColors : lightColors;
}

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = { sm: 10, md: 16, lg: 24 };
