import { alpha, createTheme, lighten } from '@mui/material/styles';

export type ThemeMode = 'light' | 'dark';
export type ThemePaletteName = 'indigo' | 'blue' | 'teal' | 'violet' | 'rose' | 'amber';

export const themePalettes: Record<
  ThemePaletteName,
  { light: string; dark: string; secondary: string }
> = {
  indigo: { light: '#4f46e5', dark: '#a5b4fc', secondary: '#c2185b' },
  blue: { light: '#1565c0', dark: '#90caf9', secondary: '#00796b' },
  teal: { light: '#00796b', dark: '#80cbc4', secondary: '#5c6bc0' },
  violet: { light: '#7b1fa2', dark: '#ce93d8', secondary: '#00796b' },
  rose: { light: '#c2185b', dark: '#f48fb1', secondary: '#5c6bc0' },
  amber: { light: '#b45309', dark: '#ffcc80', secondary: '#5c6bc0' },
};

export function createAppTheme(mode: ThemeMode, paletteName: ThemePaletteName) {
  const palette = themePalettes[paletteName];
  const isDark = mode === 'dark';

  return createTheme({
    palette: {
      mode,
      contrastThreshold: 4.5,
      primary: {
        main: isDark ? palette.dark : palette.light,
        contrastText: isDark ? '#111827' : '#fff',
      },
      secondary: {
        main: isDark ? lighten(palette.secondary, 0.3) : palette.secondary,
      },
      background: {
        default: isDark ? '#0b1120' : '#f5f7fb',
        paper: isDark ? '#151e30' : '#ffffff',
      },
      ...(isDark && {
        text: {
          primary: '#e7edf7',
          secondary: '#a6b3c8',
          disabled: '#8491a8',
        },
        action: {
          active: 'rgba(231,237,247,0.72)',
          hover: alpha(palette.dark, 0.08),
          selected: alpha(palette.dark, 0.16),
          disabled: 'rgba(231,237,247,0.32)',
          disabledBackground: 'rgba(148,163,184,0.12)',
          focus: alpha(palette.dark, 0.12),
        },
      }),
      divider: isDark ? 'rgba(148,163,184,0.24)' : 'rgba(15,23,42,0.14)',
    },
    typography: {
      fontFamily: [
        'system-ui',
        '-apple-system',
        '"Segoe UI"',
        'Roboto',
        '"Helvetica Neue"',
        'Arial',
        'sans-serif',
      ].join(','),
      h3: { fontWeight: 700 },
      h4: { fontWeight: 600 },
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
    },
    shape: {
      borderRadius: 12,
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: (theme) => ({
          body: {
            backgroundColor: theme.palette.background.default,
            transition: 'background-color 160ms ease, color 160ms ease',
          },
          '*': {
            scrollbarColor: `${theme.palette.divider} transparent`,
            scrollbarWidth: 'thin',
          },
          '*::-webkit-scrollbar': {
            width: 8,
            height: 8,
          },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: theme.palette.divider,
            borderRadius: 999,
            border: '2px solid transparent',
            backgroundClip: 'content-box',
          },
          '*::-webkit-scrollbar-thumb:hover': {
            backgroundColor: isDark
              ? 'rgba(148,163,184,0.48)'
              : theme.palette.action.disabled,
            backgroundClip: 'content-box',
          },
        }),
      },
      MuiButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
            boxShadow: isDark
              ? '0 2px 8px rgb(0 0 0 / 0.28)'
              : '0 1px 3px rgb(15 23 42 / 0.08)',
          },
        },
      },
    },
  });
}
