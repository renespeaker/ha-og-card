// Vorschau-Bilder mit ausgedachten Werten: node test/preview.mjs → docs/vorschau*.png (OUT=ordner: mehr Fälle, dazu ein Bedientest)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { scene, NOW, NAMES, ROOMS_NOW, ROOMS_LATER } from './fixture.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-og-card.js', 'utf8');
const dir = process.env.OUT || 'docs';
const shots = [['vorschau', 'laeuft', false, ROOMS_LATER], ['vorschau-dunkel', 'laeuft', true, ROOMS_LATER], ['vorschau-fenster', 'fertig', false, ROOMS_LATER, 'washer']];
if (process.env.OUT) shots.push(['heute', 'laeuft', false, ROOMS_NOW], ['aus', 'aus', false, ROOMS_NOW], ['stumm', 'stumm', true, ROOMS_NOW], ['aus-dunkel', 'aus', true, ROOMS_NOW], ['fertig', 'fertig', false, ROOMS_NOW], ['ohne-raeume', 'laeuft', false, []], ['fenster-trockner', 'aus', true, ROOMS_NOW, 'dryer']);
const browser = await chromium.launch();
await Promise.all(shots.map(async ([name, sc, dark, rooms, pop]) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(3000);
  page.on('pageerror', (e) => { console.log('Fehler:', e.message); process.exitCode = 1; });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('Browser:', m.text()));
  await page.setContent('<body style="margin:0"></body>');
  await page.addScriptTag({ content: card });
  await page.evaluate(({ data, now, names, dark, rooms }) => {
    const el = document.createElement('ha-og-card');
    el.setConfig({ theme: 'auto', height: '1024px', rooms });
    el._now = () => new Date(now);
    window.calls = [];
    el.hass = { ...data, themes: { darkMode: dark }, formatEntityState: (s, v) => names[v ?? s.state] || (v ?? s.state), callService: async (...a) => { window.calls.push(a); } };
    document.body.appendChild(el);
  }, { data: scene(sc), now: NOW.getTime(), names: NAMES, dark, rooms });
  await page.waitForTimeout(300);
  if (pop) { await page.click(`.foot [data-kind="${pop}"]`); await page.waitForTimeout(100); }
  const over = await page.evaluate(() => [...document.querySelector('ha-og-card').shadowRoot.querySelectorAll('.c,.sub,.ttl,.big,.tile b,.tile small,.chip span,.room .s,.room .n,.btn,.fz,.opts,.progs')].filter((e) => e.scrollHeight > e.clientHeight + 2 && !e.matches('.big,.ttl,.tile b') || e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.scrollWidth}/${e.clientWidth} ${e.scrollHeight}/${e.clientHeight} ${e.textContent.slice(0, 40)}`));
  if (over.length) console.log(name, 'abgeschnitten:', over);
  await page.screenshot({ path: `${dir}/${name}.png` });
  if (process.env.OUT && name === 'vorschau') {
    await page.click('[data-act="light"][data-room="0"]');
    await page.click('[data-room="3"][data-svc="close_cover"]');
    await page.click('text=Alle Rollos zu');
    await page.click('text=Alle Lichter aus');
    await page.click('.dev [data-id="button.trockner_programm_stoppen"]');
    assert.equal(await page.evaluate(() => window.calls.length), 4); // Stopp fragt erst nach
    await page.click('text=Wirklich stoppen?');
    const calls = await page.evaluate(() => window.calls);
    assert.deepEqual(calls[0], ['homeassistant', 'turn_off', { entity_id: ['switch.kind_1'] }]);
    assert.deepEqual(calls[1], ['cover', 'close_cover', { entity_id: ['cover.eltern_1', 'cover.eltern_2'] }]);
    assert.equal(calls[2][2].entity_id.length, 5);
    assert.deepEqual(calls[4], ['button', 'press', { entity_id: 'button.trockner_programm_stoppen' }]);
    console.log('Bedienung ok');
  }
  if (name === 'stumm') {
    await page.click('[data-act="reload"]');
    assert.deepEqual((await page.evaluate(() => window.calls))[0], ['homeassistant', 'reload_config_entry', { entity_id: 'sensor.waschmaschine_betriebszustand' }]);
    console.log('Neu verbinden ok');
  }
  if (process.env.OUT && name === 'vorschau-fenster') {
    await page.click('.pop [data-opt$="_auto_40"]');
    await page.click('.pop [data-opt$="g_c_60"]');
    await page.click('[data-act="popstart"]');
    await page.waitForTimeout(50);
    const calls = await page.evaluate(() => window.calls);
    assert.equal(calls[0][1], 'set_program_and_options');
    assert.match(calls[0][2].program, /auto_40$/);
    assert.match(calls[0][2].laundry_care_washer_option_temperature, /g_c_60$/);
    assert.equal(calls[0][2].laundry_care_washer_option_spin_speed, undefined); // anderes Programm: Vorgabe des Programms
    console.log('Start ok');
  }
  await ctx.close();
}));
await browser.close();
