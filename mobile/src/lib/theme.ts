import { useColorScheme, type ViewStyle } from 'react-native';

import { dark, light, type Palette } from '@/lib/palette';

export type { Palette };

export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 18, lg: 24, pill: 999 } as const;

/** One pane of glass. Spread it on anything that sits on the page. */
export function glass(c: Palette): ViewStyle {
  return { backgroundColor: c.card, backgroundImage: c.sheen, borderColor: c.border, borderWidth: 1, boxShadow: c.shadow };
}

export function statusColor(status: string, c: Palette): { fg: string; bg: string } {
  switch (status) {
    case 'doing':
      return { fg: c.doing, bg: c.doingSoft };
    case 'blocked':
      return { fg: c.danger, bg: c.dangerSoft };
    case 'review':
      return { fg: c.warning, bg: c.warningSoft };
    case 'done':
      return { fg: c.success, bg: c.successSoft };
    default:
      return { fg: c.textMuted, bg: c.inset };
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
