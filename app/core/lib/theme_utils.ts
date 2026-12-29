import type { ThemeId, WaveformPalette } from '../../types/models';

export function normalizeTheme(theme: unknown): ThemeId {
  return theme === 'original' ? 'original' : 'shenzhen';
}

export function waveformFontFamily(theme: unknown) {
  return normalizeTheme(theme) === 'shenzhen' ? 'Share Tech Mono' : 'IBM Plex Mono';
}

export function waveformPalette(theme: unknown): WaveformPalette {
  if (normalizeTheme(theme) === 'shenzhen') {
    return {
      bg: [12, 16, 25],
      axis: [68, 81, 105],
      grid: [48, 58, 77],
      label: [207, 217, 235],
      trace: [103, 221, 195],
      value: [244, 188, 103],
      time: [162, 176, 196],
      hint: [162, 176, 196]
    };
  }
  return {
    bg: [248, 250, 254],
    axis: [153, 168, 188],
    grid: [214, 220, 230],
    label: [17, 22, 36],
    trace: [23, 72, 217],
    value: [149, 79, 6],
    time: [81, 94, 112],
    hint: [81, 94, 112]
  };
}
