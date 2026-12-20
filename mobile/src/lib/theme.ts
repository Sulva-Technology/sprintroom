import { useColorScheme } from 'react-native';

/** SprintRoom palette, matching the web app's manifest and accent colour. */
const light = {
  background: '#F7F8FA',
  card: '#FFFFFF',
  text: '#0F172A',
  textMuted: '#64748B',
  border: '#E2E8F0',
  primary: '#2563EB',
  primaryText: '#FFFFFF',
  primarySoft: '#DBEAFE',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  chip: '#F1F5F9',
};

const dark: typeof light = {
  background: '#0B1120',
  card: '#111827',
  text: '#F8FAFC',
  textMuted: '#94A3B8',
  border: '#1F2937',
  primary: '#3B82F6',
  primaryText: '#FFFFFF',
  primarySoft: '#1E3A8A',
  danger: '#F87171',
  dangerSoft: '#450A0A',
  warning: '#FBBF24',
  warningSoft: '#451A03',
  success: '#4ADE80',
  successSoft: '#052E16',
  chip: '#1E293B',
};

export type Palette = typeof light;

export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export function statusColor(status: string, c: Palette): { fg: string; bg: string } {
  switch (status) {
    case 'doing':
      return { fg: c.primary, bg: c.primarySoft };
    case 'blocked':
      return { fg: c.danger, bg: c.dangerSoft };
    case 'review':
      return { fg: c.warning, bg: c.warningSoft };
    case 'done':
      return { fg: c.success, bg: c.successSoft };
    default:
      return { fg: c.textMuted, bg: c.chip };
  }
}

export function priorityColor(priority: string | null, c: Palette): string {
  switch (priority) {
    case 'urgent':
      return c.danger;
    case 'high':
      return c.warning;
    case 'low':
      return c.textMuted;
    default:
      return c.primary;
  }
}
