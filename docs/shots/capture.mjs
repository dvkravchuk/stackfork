// Writes docs/public/band/band-{apps,pane}-{light,dark}.png from band.html at 2x.
// Needs Playwright with Chromium (npx playwright install chromium). Run: node docs/shots/capture.mjs
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(here, '..', 'public', 'band')
const { chromium } = createRequire(import.meta.url)('playwright')

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1100, height: 800 } })
for (const view of ['apps', 'pane'])
	for (const theme of ['light', 'dark']) {
		const url = new URL(pathToFileURL(path.join(here, 'band.html')))
		url.search = new URLSearchParams({ view, theme }).toString()
		await page.goto(url.href)
		await page.evaluate(() => document.fonts.ready)
		const file = path.join(out, `band-${view}-${theme}.png`)
		await page.locator(`#${view}`).screenshot({ path: file })
		const box = await page.locator(`#${view}`).boundingBox()
		console.log(`${path.relative(process.cwd(), file)} ${Math.round(box.width)}x${Math.round(box.height)}`)
	}
await browser.close()
