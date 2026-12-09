// Photographs the Journeys fixture (visual/fixture.tsx, built into visual/out/) at the widths a container is drawn
// at, 380, 280 and 200 px, and at full width, light and dark: a journey with its steps and cards, the journeys under
// it and its settings; every fold open with a step's "more" and a closed card's "mark why" pressed; a step being
// moved to another journey; and a step's editor open with Remove pressed (`CASES`). Writes PNGs to visual/shots/ and fails
// when the page threw or anything on it is wider than the window (Jalez/kehikko-journeys#93): the document's
// scrollWidth must not exceed its clientWidth, and every element that reaches past the right edge is named.
//
//   node visual/shoot.mjs        (after `bunx vite build --config visual/vite.config.ts`; see .github/workflows/visual.yml)
//
// The built page is answered from visual/out/ by Playwright itself (`context.route`) under a made-up address: no
// server is started and no port is taken, and Chromium runs the module script it would refuse from a file:// address.
// Playwright makes visual/shots/ when it writes the first picture.

import { existsSync, statSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'out')
const shots = join(here, 'shots')
const origin = 'http://fixture.invalid/'
/* Where the build puts the page: under the path of visual/index.html in the module (visual/vite.config.ts). */
const page = `${origin}visual/index.html`

/** A request for the made-up address, answered from the build; anything outside it is refused. */
async function answer(route) {
  const path = normalize(join(out, decodeURIComponent(new URL(route.request().url()).pathname)))
  const file = path.endsWith(sep) ? join(path, 'index.html') : path
  if (!file.startsWith(out + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404 })
  return route.fulfill({ path: file })
}

/*
 * The three widths a container is checked at, two just above where a step's title row stops wrapping (26rem,
 * 416 px), and a wide one: at full width the page looks as it did.
 */
const WIDTHS = [380, 280, 200, 420, 460, 1100]
const THEMES = ['light', 'dark']
/* `press`: what the shot presses first, in order (Playwright selectors), as the person would. */
const CASES = [
  { name: 'journey', query: '' },
  { name: 'unfolded', query: 'unfold=1', press: ['[data-more="1"]', 'text=mark why'] },
  { name: 'moving', query: '', press: ['[data-more="1"]', 'text=Move…'] },
  { name: 'editing', query: 'editing=1', press: ['[data-remove="ask"]'] },
]

/** Whether anything is wider than the window, and what: the outermost elements whose right edge is past it. */
async function overflow(page) {
  return page.evaluate(() => {
    const root = document.documentElement
    const edge = root.clientWidth
    const past = [...document.body.querySelectorAll('*')].filter((one) => one.getBoundingClientRect().right > edge + 0.5)
    const outermost = past.filter((one) => !past.includes(one.parentElement))
    const said = outermost.slice(0, 8).map((one) => {
      const box = one.getBoundingClientRect()
      const text = (one.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60)
      return `<${one.tagName.toLowerCase()} class="${one.getAttribute('class') ?? ''}"> ${Math.round(box.width)}px wide, ends at ${Math.round(box.right)}px: "${text}"`
    })
    return { scroll: root.scrollWidth, client: edge, said }
  })
}

const browser = await chromium.launch()
const wrong = []
try {
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      for (const shot of CASES) {
        const context = await browser.newContext({ viewport: { width, height: 720 }, deviceScaleFactor: 2, colorScheme: theme })
        await context.route(`${origin}**`, answer)
        const tab = await context.newPage()
        const errors = []
        tab.on('pageerror', (error) => errors.push(String(error)))
        await tab.goto(`${page}?${shot.query}&theme=${theme}`)
        await tab.waitForSelector('[data-step="1"]')
        for (const selector of shot.press ?? []) await tab.locator(selector).first().click()
        await tab.waitForTimeout(200)
        if (errors.length) wrong.push(`${shot.name} ${width} ${theme}: ${errors.join('; ')}`)
        const seen = await overflow(tab)
        if (seen.scroll > seen.client || seen.said.length) {
          wrong.push(`${shot.name} at ${width}px ${theme}: scrollWidth ${seen.scroll} > clientWidth ${seen.client}\n  ${seen.said.join('\n  ')}`)
        }
        const file = join(shots, `journeys-${shot.name}-${width}-${theme}.png`)
        await tab.screenshot({ path: file, fullPage: true })
        console.log(file)
        await context.close()
      }
    }
  }
} finally {
  await browser.close()
}
if (wrong.length) {
  console.error(`Not right:\n${wrong.join('\n')}`)
  process.exit(1)
}
