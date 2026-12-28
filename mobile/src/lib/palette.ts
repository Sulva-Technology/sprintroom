/**
 * Every colour in the app. Surfaces are frosted glass over a soft wash of the
 * logo's own colours, so `card` and `chip` are see-through on purpose.
 */
export const light = {
  /** The wash behind every screen: a base with soft pools of light on it. */
  background: '#F6F5F3',
  aurora: ['222, 212, 255, 0.85', '255, 212, 188, 0.80', '176, 236, 220, 0.70', '255, 226, 196, 0.70'],
  card: 'rgba(255, 255, 255, 0.52)',
  chip: 'rgba(255, 255, 255, 0.50)',
  /** Glass that sits inside glass: progress tracks, off days. */
  inset: 'rgba(16, 24, 32, 0.09)',
  /** The light catching the top of a pane. */
  sheen: 'linear-gradient(165deg, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.08) 60%, rgba(255, 255, 255, 0.22) 100%)',
  border: 'rgba(255, 255, 255, 0.85)',
  shadow: '0px 10px 28px rgba(54, 44, 72, 0.10)',
  /** Header and tab bar tint, over a real blur. */
  bar: 'rgba(255, 255, 255, 0.46)',
  barSolid: 'rgba(250, 248, 246, 0.96)',
  text: '#14181C',
  textMuted: '#4A525C',
  line: 'rgba(16, 24, 32, 0.10)',
  /** Solid: main buttons and the chosen chip. */
  ink: '#14181C',
  inkText: '#FFFFFF',
  /** Links, ticks and progress. */
  primary: '#0A5F54',
  primaryText: '#FFFFFF',
  primarySoft: 'rgba(118, 224, 196, 0.42)',
  doing: '#5B2FB8',
  doingSoft: 'rgba(196, 176, 255, 0.45)',
  danger: '#A8201A',
  dangerSoft: 'rgba(255, 190, 182, 0.55)',
  warning: '#824000',
  warningSoft: 'rgba(255, 214, 138, 0.55)',
  success: '#1C5F2C',
  successSoft: 'rgba(170, 232, 170, 0.50)',
};

export type Palette = typeof light;

export const dark: Palette = {
  background: '#08090D',
  aurora: ['20, 100, 106, 0.42', '156, 62, 92, 0.32', '84, 66, 178, 0.42', '30, 110, 104, 0.30'],
  card: 'rgba(255, 255, 255, 0.06)',
  chip: 'rgba(255, 255, 255, 0.10)',
  inset: 'rgba(255, 255, 255, 0.10)',
  sheen: 'linear-gradient(165deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0.01) 55%, rgba(255, 255, 255, 0.04) 100%)',
  border: 'rgba(255, 255, 255, 0.16)',
  shadow: '0px 12px 32px rgba(0, 0, 0, 0.28)',
  bar: 'rgba(18, 19, 26, 0.55)',
  barSolid: 'rgba(18, 19, 26, 0.97)',
  text: '#F6F7F8',
  textMuted: '#CBD0D7',
  line: 'rgba(255, 255, 255, 0.12)',
  ink: '#F6F7F8',
  inkText: '#14181C',
  primary: '#8CF0D8',
  primaryText: '#0B1F1B',
  primarySoft: 'rgba(80, 210, 180, 0.18)',
  doing: '#DCD1FF',
  doingSoft: 'rgba(150, 120, 255, 0.22)',
  danger: '#FFC4BD',
  dangerSoft: 'rgba(255, 90, 80, 0.18)',
  warning: '#FFD27A',
  warningSoft: 'rgba(255, 180, 60, 0.16)',
  success: '#B4EDB6',
  successSoft: 'rgba(110, 220, 120, 0.15)',
};
