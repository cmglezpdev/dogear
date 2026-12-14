// The app's reading themes, with the values in src/renderer/src/readers/themes.ts. global.css
// repeats them.
export const themes = [
  { id: 'light', label: 'Light', background: '#f8f7f3', foreground: '#292b26' },
  { id: 'sepia', label: 'Sepia', background: '#f4ecd8', foreground: '#433422' },
  { id: 'dark', label: 'Dark', background: '#20221e', foreground: '#e3e5db' },
  { id: 'contrast', label: 'Contrast', background: '#000000', foreground: '#ffffff' },
] as const

export const defaultTheme = 'sepia'
