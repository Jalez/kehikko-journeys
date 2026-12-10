// Frames the Journeys fixture the way the host frames a module (Kehikot's `src/canvas/Frames.tsx`: a wrapper placed by
// `transform`, clipped with rounded bottom corners, sized to its container — 0×0 when the container is not on screen —
// and hidden with `visibility`, with the page in a cross-origin iframe inside it), takes it through what a person does
// to a container — first shown at nothing and then grown, hidden and shown, switched while scrolled down, shortened
// while scrolled — and photographs the frame from the host's side after each, WITHOUT scrolling it. A frame whose
// picture is one flat colour is the blank the person has to scroll away; the run fails on one.
//
//   node visual/blank.mjs [chromium|webkit ...]    (after `bunx vite build --config visual/vite.config.ts`)
//
// The pictures go to visual/shots/blank-<browser>-<case>.png, with what the page said about its scroll beside each.

import { existsSync, statSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as playwright from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'out')
const shots = join(here, 'shots')
const HOST = 'http://host.invalid/'
const MODULE = 'http://module.invalid/'
const W = 380
const H = 600
const AT = { x: 40, y: 60 }

async function answer(route) {
  const path = normalize(join(out, decodeURIComponent(new URL(route.request().url()).pathname)))
  const file = path.endsWith(sep) ? join(path, 'index.html') : path
  if (!file.startsWith(out + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404 })
  return route.fulfill({ path: file })
}

/* The host's side: the layer, the wrapper as `Frames.tsx` styles it, and the iframe as `ModuleFrame.tsx` does. */
const HOST_PAGE = `<!doctype html>
<html style="background:#18181b"><body style="margin:0;height:100vh;position:relative">
<div style="pointer-events:none;position:absolute;inset:0">
  <div id="wrap" style="position:absolute;top:0;left:0;overflow:hidden;border-bottom-left-radius:8px;border-bottom-right-radius:8px;transform:translate(${AT.x}px,${AT.y}px);width:0;height:0;visibility:hidden">
    <iframe id="frame" src="${MODULE}visual/index.html?theme=dark" style="width:100%;height:100%;border:0;background:#fff;color-scheme:light"></iframe>
  </div>
</div>
<script>
  window.at = null
  addEventListener('message', (e) => { if (e.data && e.data.fixture === 'at') window.at = e.data })
  window.tell = (m) => document.getElementById('frame').contentWindow.postMessage(m, '*')
  window.place = (w, h, visible) => { const s = document.getElementById('wrap').style; s.width = w + 'px'; s.height = h + 'px'; s.visibility = visible ? 'visible' : 'hidden' }
</script>
</body></html>`

const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** Tell the page something and wait for it to say where it stands. */
async function tell(tab, message) {
  await tab.evaluate((m) => {
    window.at = null
    window.tell(m)
  }, message)
  await tab.waitForFunction(() => window.at !== null)
  return tab.evaluate(() => window.at)
}

const place = (tab, w, h, visible) => tab.evaluate(([w, h, visible]) => window.place(w, h, visible), [w, h, visible])

/** The share of the picture that is not its commonest colour, measured by a page of the same browser. */
async function inked(judge, png) {
  return judge.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const g = canvas.getContext('2d')
    g.drawImage(img, 0, 0)
    const data = g.getImageData(0, 0, img.width, img.height).data
    const counts = new Map()
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const most = Math.max(...counts.values())
    return 1 - most / (data.length / 4)
  }, png.toString('base64'))
}

/*
 * Each case starts from a fresh frame, loaded at 0×0 and hidden as the host loads one, then does what a person does.
 * `steps` posts a journey of that many steps; `scroll` gives a kept scroll back; `place` is the host moving the frame.
 */
const CASES = [
  { name: 'grown-from-zero', run: async (tab) => place(tab, W, H, true) },
  {
    name: 'restored-at-zero-then-grown',
    run: async (tab) => {
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, W, H, true)
    },
  },
  {
    name: 'grown-while-visible',
    run: async (tab) => {
      await place(tab, 0, 0, true)
      await pause(150)
      await place(tab, W, H, true)
    },
  },
  {
    name: 'hidden-switched-shown',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, W, H, false)
      await tell(tab, { fixture: 'steps', n: 1 })
      await tell(tab, { fixture: 'steps', n: 40 })
      await place(tab, W, H, true)
    },
  },
  {
    name: 'shortened-while-scrolled',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 99999 })
      await tell(tab, { fixture: 'steps', n: 1 })
    },
  },
  {
    name: 'hidden-shortened-shown',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 99999 })
      await place(tab, W, H, false)
      await tell(tab, { fixture: 'steps', n: 1 })
      await place(tab, W, H, true)
    },
  },
  {
    name: 'away-at-zero-switched-restored-shown',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, 0, 0, false)
      await tell(tab, { fixture: 'steps', n: 1 })
      await tell(tab, { fixture: 'steps', n: 40 })
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, W, H, true)
    },
  },
  {
    name: 'away-at-zero-shortened-shown',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 99999 })
      await place(tab, 0, 0, false)
      await tell(tab, { fixture: 'steps', n: 1 })
      await place(tab, W, H, true)
    },
  },
  {
    /* What the page did since 1.21.1 after it was shown: `repaint` 100 and 500 ms later. */
    name: 'hidden-switched-shown-repainted',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, W, H, false)
      await tell(tab, { fixture: 'steps', n: 1 })
      await tell(tab, { fixture: 'steps', n: 40 })
      await place(tab, W, H, true)
      await repaintLater(tab)
    },
  },
  {
    /* The page's own cover: its content `hidden` while a switch is read, then drawn, then the host shows the frame. */
    name: 'covered-switched-drawn-shown',
    run: async (tab) => {
      await place(tab, W, H, true)
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await tell(tab, { fixture: 'cover', on: true })
      await place(tab, W, H, false)
      await tell(tab, { fixture: 'steps', n: 40 })
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await tell(tab, { fixture: 'cover', on: false })
      await place(tab, W, H, true)
      await repaintLater(tab)
    },
  },
  {
    name: 'covered-at-zero-drawn-grown',
    run: async (tab) => {
      await tell(tab, { fixture: 'cover', on: true })
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await tell(tab, { fixture: 'cover', on: false })
      await tell(tab, { fixture: 'scroll', top: 2500 })
      await place(tab, W, H, true)
      await repaintLater(tab)
    },
  },
]

/** The repaint 1.21.1 runs after a show, at the same moments. */
const repaintLater = (tab) =>
  tab.evaluate(() => {
    for (const ms of [100, 500]) setTimeout(() => window.tell({ fixture: 'repaint' }), ms)
  })

/* When, in ms after the case is done, the frame is photographed: during the repaints and after them. */
const MOMENTS = [30, 125, 160, 520, 900]

const names = process.argv.slice(2)
const browsers = names.length ? names : ['chromium', 'webkit']
const wrong = []
for (const name of browsers) {
  const browser = await playwright[name].launch()
  try {
    const judge = await (await browser.newContext()).newPage()
    for (const shot of CASES) {
      const context = await browser.newContext({ viewport: { width: 500, height: 760 }, deviceScaleFactor: 1 })
      await context.route(`${MODULE}**`, answer)
      await context.route(`${HOST}**`, (route) => route.fulfill({ contentType: 'text/html', body: HOST_PAGE }))
      const tab = await context.newPage()
      const errors = []
      tab.on('pageerror', (error) => errors.push(String(error)))
      await tab.goto(HOST)
      const frame = await (await tab.waitForSelector('#frame', { state: 'attached' })).contentFrame()
      await frame.waitForSelector('[data-step="1"]', { state: 'attached' })
      await shot.run(tab)
      const start = Date.now()
      const pngs = []
      for (const ms of MOMENTS) {
        await pause(Math.max(0, start + ms - Date.now()))
        const last = ms === MOMENTS[MOMENTS.length - 1]
        const path = join(shots, `blank-${name}-${shot.name}${last ? '' : `-${ms}ms`}.png`)
        pngs.push([ms, await tab.screenshot({ path, clip: { ...AT, width: W, height: H } })])
      }
      const at = await tell(tab, { fixture: 'where' })
      for (const [ms, png] of pngs) {
        const ink = await inked(judge, png)
        const said = `${name} ${shot.name} +${ms}ms: ${(ink * 100).toFixed(2)}% inked, scrollTop ${at.top} of ${at.height} (${at.client} tall)`
        console.log(said)
        if (ink < 0.005) wrong.push(`${said}: BLANK`)
      }
      if (errors.length) wrong.push(`${name} ${shot.name}: ${errors.join('; ')}`)
      await context.close()
    }
  } finally {
    await browser.close()
  }
}
if (wrong.length) {
  console.error(`Blank until scrolled:\n${wrong.join('\n')}`)
  process.exit(1)
}
