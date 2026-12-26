// Opens every evidence item of a case in every viewer tab, saves a screenshot of each and prints page overflow, error banners and console problems.
//   PW=~/pw node docs/forensics-handoff/tools/casewalk.mjs 1440 lab-mail suspicious-login:operating-system-forensics
// PW is a folder outside the repository with playwright-core (npm install playwright-core; npx playwright-core install chromium-headless-shell).
// The site has to run: cd frontend && npx vite --port 5199. BASE, OUT and CHROMIUM (path of a browser) change the defaults.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), PW = path.resolve(process.env.PW ?? '.'), BASE = process.env.BASE ?? 'http://localhost:5199', OUT = process.env.OUT ?? path.join(PW, 'walk')
const { chromium } = createRequire(path.join(PW, 'package.json'))('playwright-core')
fs.mkdirSync(OUT, { recursive: true })
async function start({ width, height }) {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
  const page = await (await browser.newContext({ viewport: { width, height }, locale: 'en-US' })).newPage(), problems = []
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text().slice(0, 300)}`) })
  page.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 400)}`))
  return { browser, page, problems }
}
const width = Number(process.argv[2] ?? 1440), dir = path.join(OUT, '/')
const height = width < 600 ? 844 : 900
for (const spec of process.argv.slice(3)) {
  const [id, course] = spec.split(':')
  const { browser, page, problems } = await start({ width, height })
  page.setDefaultTimeout(8000)
  const shots = []
  try {
    await page.goto(`${BASE}/forensics-lab?case=${id}${course ? `&course=${course}` : ''}`)
    await page.getByRole('button', { name: 'Verify original' }).first().waitFor({ timeout: 30000 })
    const n = await page.getByRole('button', { name: 'Verify original' }).count()
    for (let i = 0; i < n; i++) { await page.getByRole('button', { name: 'Verify original' }).nth(i).click(); await page.waitForTimeout(80) }
    for (let i = 0; i < n; i++) { const b = page.getByRole('button', { name: 'Make a working copy' }).first(); if (await b.count()) { await b.click(); await page.waitForTimeout(150) } }
    const items = JSON.parse(fs.readFileSync(path.join(ROOT, `content/digital-forensics/cases/${id}.json`))).evidence
    for (const item of items) {
      const nav = width < 900 ? page.getByRole('tablist', { name: 'Workbench areas' }).getByRole('tab', { name: 'Evidence', exact: true }) : page.getByRole('button', { name: 'Evidence', exact: true })
      await nav.first().click(); await page.waitForTimeout(150)
      const row = page.locator('.wb-tree-row', { hasText: item.id }).first()
      await row.click(); await page.waitForTimeout(500)
      const list = page.getByRole('tablist', { name: 'Views of this artifact' }).getByRole('tab')
      await list.first().waitFor().catch(() => {})
      const tabs = await list.allTextContents()
      for (const [at, tab] of tabs.entries()) {
        await list.nth(at).click().catch(e => console.log('  no tab', tab, e.message.slice(0, 80)))
        await page.waitForTimeout(450)
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        const bad = await page.locator('.wb-problem, [role=alert]').allInnerTexts()
        const name = `${dir}${id}-${width}-${item.id}-${tab.trim().replace(/\W+/g, '_')}.png`
        await page.screenshot({ path: name }); shots.push({ name, label: `${item.id} ${item.name} · ${tab.trim()}` })
        if (over > 0 || bad.length) console.log(`  ${id} ${item.id} ${tab.trim()}: overflow ${over} ${bad.join(' | ').slice(0, 200)}`)
      }
      if (!tabs.length) { const name = `${dir}${id}-${width}-${item.id}.png`; await page.screenshot({ path: name }); shots.push({ name, label: `${item.id} no tabs` }) }
    }
  } catch (e) { console.log(id, 'FAILED', e.message.slice(0, 400)); await page.screenshot({ path: `${dir}${id}-${width}-fail.png` }) }
  console.log(id, width, shots.length, 'views;', [...new Set(problems.filter(p => !/500|502|ECONN/.test(p)))].slice(0, 5).join('\n') || 'no console problems')
  fs.writeFileSync(`${dir}${id}-${width}.json`, JSON.stringify(shots))
  await browser.close()
}
