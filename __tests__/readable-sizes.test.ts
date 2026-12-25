import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'node_modules' ? [] : files(join(dir, e.name))) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
  )

// A style rule, not proof a screen looks right: text this small can't be read on a phone.
it('no screen sets text smaller than 12px', () => {
  const offenders = [...files('app'), ...files('components'), ...files('mobile/src')].flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/text-\[([\d.]+)px\]|fontSize: *([\d.]+)/g)].filter((m) => Number(m[1] ?? m[2]) < 12).map((m) => `${f}: ${m[0]}`),
  )
  expect(offenders).toEqual([])
})
