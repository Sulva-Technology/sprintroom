import { describe, expect, it } from 'vitest';

import { dark, light, type Palette } from '../palette';

type Rgb = [number, number, number];

function parse(color: string): { rgb: Rgb; a: number } {
  if (color.startsWith('#')) return { rgb: [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb, a: 1 };
  const [r, g, b, a = 1] = color.replace(/rgba?\(|\)/g, '').split(',').map(Number);
  return { rgb: [r, g, b], a };
}

const over = (top: string, below: Rgb): Rgb => {
  const { rgb, a } = parse(top);
  return rgb.map((v, i) => v * a + below[i] * (1 - a)) as Rgb;
};

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every pair that falls short of 4.5 to 1, on the plain wash and at the heart of each pool of colour. */
function unreadable(c: Palette): string[] {
  const base = parse(c.background).rgb;
  const washes = [base, ...c.aurora.map((p) => over(`rgba(${p})`, base))];
  const shine = c.sheen.match(/rgba\([^)]*\)/g)!;
  const bad: string[] = [];
  const check = (name: string, fg: string, bg: Rgb) => {
    const ratio = contrast(over(fg, bg), bg);
    if (ratio < 4.5) bad.push(`${name} ${ratio.toFixed(2)}`);
  };
  for (const [i, wash] of washes.entries()) {
    const panes = shine.map((s) => over(s, over(c.card, wash)));
    for (const [where, bg] of [['wash', wash], ['chip', over(c.chip, wash)], ...panes.map((p) => ['glass', p])] as [string, Rgb][]) {
      for (const key of ['text', 'textMuted', 'primary'] as const) check(`${key} on ${where} ${i}`, c[key], bg);
    }
    for (const pane of panes) {
      for (const key of ['danger', 'warning', 'success', 'doing'] as const) {
        check(`${key} on glass ${i}`, c[key], pane);
        check(`${key} on its own tint ${i}`, c[key], over(c[`${key}Soft`], pane));
      }
      check(`textMuted on inset ${i}`, c.textMuted, over(c.inset, pane));
      check(`primary on its own tint ${i}`, c.primary, over(c.primarySoft, pane));
    }
  }
  check('inkText on ink', c.inkText, parse(c.ink).rgb);
  check('primaryText on primary', c.primaryText, parse(c.primary).rgb);
  return [...new Set(bad)];
}

describe('glass colours stay readable', () => {
  it('in light mode', () => expect(unreadable(light)).toEqual([]));
  it('in dark mode', () => expect(unreadable(dark)).toEqual([]));
});
