/* ha-og-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik ohne DOM: Geräte und Entitäten der Home-Connect-Integration finden, Zustände deuten, Texte bauen.

/** Rolle → [Domäne, translation_key …] der Home-Connect-Entitäten. */
const ROLES = {
  power: ['switch', 'power'],
  state: ['sensor', 'operation_state'],
  door: ['sensor', 'door'],
  progress: ['sensor', 'program_progress'],
  finish: ['sensor', 'program_finish_time'],
  idos1: ['sensor', 'poor_i_dos_1_fill_level'],
  idos2: ['sensor', 'poor_i_dos_2_fill_level'],
  dose1: ['number', 'washer_i_dos_1_base_level'],
  dose2: ['number', 'washer_i_dos_2_base_level'],
  active_program: ['select', 'active_program'],
  selected_program: ['select', 'selected_program'],
  temperature: ['select', 'washer_temperature'],
  spin: ['select', 'spin_speed'],
  vario: ['select', 'vario_perfect'],
  drying_target: ['select', 'drying_target'],
  pause: ['button', 'pause_program'],
  resume: ['button', 'resume_program'],
  stop: ['button', 'stop_program'],
  remote_start: ['binary_sensor', 'remote_start'],
};

const KINDS = ['washer', 'dryer'];
const KIND_NAMES = { washer: 'Waschmaschine', dryer: 'Trockner' };
const PROGRAM_PREFIX = { washer: 'laundry_care_washer_program', dryer: 'laundry_care_dryer_program' };

/** Entitäten eines Geräts nach Rolle ordnen (über den translation_key aus der Entitäts-Registry). */
function mapRoles(entries) {
  const out = {};
  for (const [role, [domain, ...keys]] of Object.entries(ROLES)) {
    for (const key of keys) {
      const hit = entries.find((e) => e.entity_id.startsWith(`${domain}.`) && e.translation_key === key);
      if (hit) { out[role] = hit.entity_id; break; }
    }
  }
  return out;
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

/** Gerätetyp erraten: aus den Programmnamen, sonst aus Namen bzw. Modell. */
function guessKind(roles, states, device) {
  for (const sel of [roles.active_program, roles.selected_program]) {
    const opts = (states[sel] && states[sel].attributes && states[sel].attributes.options) || [];
    for (const [kind, pre] of Object.entries(PROGRAM_PREFIX)) if (opts.some((o) => String(o).startsWith(pre))) return kind;
  }
  if (roles.idos1 || roles.spin || roles.temperature) return 'washer';
  if (roles.drying_target) return 'dryer';
  const n = norm(device && (device.name_by_user || device.name));
  if (/spul|dishwasher/.test(n)) return null;
  if (/wasch|washer/.test(n)) return 'washer';
  if (/trock|dryer/.test(n)) return 'dryer';
  return null;
}

/**
 * Geräte finden. config.devices darf je Typ einen Gerätenamen, eine device_id oder
 * { device, entities: { rolle: entity_id } } enthalten; sonst wird automatisch gesucht.
 */
function findDevices(hass, config = {}) {
  const reg = Object.values(hass.entities || {});
  const devices = hass.devices || {};
  const byDev = {};
  for (const e of reg) {
    if (e.platform !== 'home_connect' || !e.device_id) continue;
    (byDev[e.device_id] = byDev[e.device_id] || []).push(e);
  }
  const wanted = config.devices || {};
  const found = {};
  const used = new Set();
  const make = (kind, id, extra) => {
    const dev = devices[id] || {};
    // Die Konnektivität hat keinen eigenen translation_key, nur die Geräteklasse.
    const conn = (byDev[id] || []).find((e) => ((((hass.states || {})[e.entity_id] || {}).attributes) || {}).device_class === 'connectivity');
    const roles = { ...mapRoles(byDev[id] || []), ...(conn ? { connected: conn.entity_id } : {}), ...((extra && extra.entities) || {}) };
    found[kind] = { kind, device_id: id, name: (extra && extra.name) || dev.name_by_user || dev.name || KIND_NAMES[kind], roles };
    used.add(id);
  };
  for (const kind of KINDS) {
    const w = wanted[kind];
    if (w === false) { found[kind] = false; continue; }
    if (!w) continue;
    const spec = typeof w === 'string' ? { device: w } : w;
    const ref = spec.device;
    const id = ref && (devices[ref] ? ref : Object.keys(devices).find((d) => norm(devices[d].name_by_user || devices[d].name) === norm(ref)));
    if (id) make(kind, id, spec);
    else if (spec.entities) found[kind] = { kind, device_id: null, name: spec.name || KIND_NAMES[kind], roles: { ...spec.entities } };
  }
  for (const id of Object.keys(byDev)) {
    if (used.has(id)) continue;
    const kind = guessKind(mapRoles(byDev[id]), hass.states || {}, devices[id]);
    if (kind && found[kind] === undefined) make(kind, id);
  }
  for (const k of KINDS) if (found[k] === false) delete found[k];
  return found;
}

// ---------- Zustände ----------

const RUN = ['run', 'pause', 'delayedstart', 'actionrequired', 'aborting'];
const st = (states, id) => (id && states[id]) || null;
const val = (states, id) => { const s = st(states, id); return s ? s.state : null; };
const live = (v) => v !== null && v !== 'unavailable' && v !== 'unknown';

/** Betriebszustand in Kurzform: aus, bereit, laeuft, pause, start (verzögert), fertig, fehler, offline. */
function phase(states, roles) {
  const op = val(states, roles.state);
  const pw = val(states, roles.power);
  if (op === 'unavailable' || (op === null && pw === 'unavailable')) return 'offline';
  if (op === 'run' || op === 'aborting') return 'laeuft';
  if (op === 'pause') return 'pause';
  if (op === 'delayedstart') return 'start';
  if (op === 'actionrequired') return 'aktion';
  if (op === 'finished') return 'fertig';
  if (op === 'error') return 'fehler';
  if (pw === 'off' || op === 'inactive') return 'aus';
  return 'bereit';
}
/** Ohne Verbindung und Home Assistant weiß nicht, warum: Das Gerät kann trotzdem laufen (home-assistant/core#196882). */
const noData = (states, roles) => phase(states, roles) === 'offline' && val(states, roles.connected) !== 'off';
const PHASE_WORD = { offline: 'Offline', laeuft: 'Läuft', pause: 'Pause', start: 'Startet später', aktion: 'Bitte ansehen', fertig: 'Fertig', fehler: 'Fehler', aus: 'Aus', bereit: 'Bereit' };
const isActive = (p) => ['laeuft', 'pause', 'start', 'aktion'].includes(p);

function progress(states, roles) {
  const v = Number(val(states, roles.progress));
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
}

function finishTime(states, roles) {
  const v = val(states, roles.finish);
  if (!live(v)) return null;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : t;
}

function minutesLeft(finish, now) {
  if (!finish) return null;
  return Math.max(0, Math.round((finish - now) / 60000));
}

const pad = (n) => String(n).padStart(2, '0');
function hhmm(d) {
  if (!d) return '';
  const t = d instanceof Date ? d : new Date(d);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** „18 Min.“, „1 Std. 05 Min.“ */
function duration(min) {
  if (min === null || min === undefined) return '';
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std. ${pad(min % 60)} Min.`;
}

/** Ereignis-Sensor (confirmed/off/present): ist der Hinweis gerade aktiv? */
const alertOn = (states, id) => ['present', 'confirmed'].includes(val(states, id));

/** i-Dos-Behälter der Waschmaschine: Füllstand und eingestellte Menge. */
function idos(states, roles) {
  return [1, 2].filter((n) => roles[`idos${n}`] || roles[`dose${n}`]).map((n) => {
    const v = val(states, roles[`dose${n}`]);
    const a = (st(states, roles[`dose${n}`]) || {}).attributes || {};
    const known = live(val(states, roles[`idos${n}`]));
    return { name: `i-Dos ${n}`, low: alertOn(states, roles[`idos${n}`]), known, dose: live(v) && Number.isFinite(Number(v)) ? `${Math.round(Number(v))} ${a.unit_of_measurement || 'ml'}` : '' };
  });
}

// ---------- Räume mit Licht und Rollo ----------

const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** Licht und Rollo eines Raums zusammenfassen. */
function roomState(states, room) {
  const lights = list(room.light);
  const covers = list(room.cover);
  const lv = lights.map((id) => val(states, id));
  const pos = covers.map((id) => {
    const s = st(states, id);
    if (!s || !live(s.state)) return null;
    const p = s.attributes && s.attributes.current_position;
    if (Number.isFinite(p)) return p;
    return s.state === 'open' ? 100 : s.state === 'closed' ? 0 : null;
  }).filter((p) => p !== null);
  const position = pos.length ? Math.round(pos.reduce((a, b) => a + b, 0) / pos.length) : null;
  const on = lv.includes('on');
  const words = [];
  if (lights.length) words.push(on ? 'Licht an' : lv.some(live) ? 'Licht aus' : 'Licht nicht erreichbar');
  if (covers.length) words.push(position === null ? 'Rollo nicht erreichbar' : position >= 99 ? 'Rollo offen' : position <= 1 ? 'Rollo zu' : `Rollo ${position} % offen`);
  return { lights, covers, on, lightOk: lv.some(live), coverOk: position !== null, position, text: words.join(' · ') || 'noch kein Schalter' };
}

/** Text und Grundzustand für die Kopfzeile. */
function overview(devs, states, now, rooms = []) {
  const items = KINDS.filter((k) => devs[k]).map((k) => {
    const d = devs[k];
    const p = phase(states, d.roles);
    const fin = isActive(p) ? finishTime(states, d.roles) : null;
    return { kind: k, name: d.name, phase: p, finish: fin, left: minutesLeft(fin, now) };
  });
  const by = (k) => items.find((x) => x.kind === k);
  const runs = items.filter((x) => isActive(x.phase));
  const silent = items.filter((x) => noData(states, devs[x.kind].roles));
  const alarm = items.find((x) => x.phase === 'fehler' || x.phase === 'aktion');
  const done = items.filter((x) => x.phase === 'fertig');
  const sub = [];
  const about = (x) => (x.finish ? `${x.name} bis ${hhmm(x.finish)}` : `${x.name} ${PHASE_WORD[x.phase].toLowerCase()}`);
  let title;
  let level = 'calm';
  let lead = null;
  if (alarm) {
    lead = alarm;
    level = 'bad';
    title = `${alarm.name}: ${alarm.phase === 'fehler' ? 'Fehler' : 'bitte ansehen'}`;
  } else if (done.length) {
    level = 'done';
    title = `${done.map((x) => x.name).join(' und ')} fertig`;
    const dryer = by('dryer');
    if (done.length === 1 && done[0].kind === 'washer' && dryer && ['aus', 'bereit'].includes(dryer.phase)) sub.push('Trockner ist frei');
  } else if (runs.length) {
    lead = runs[0];
    level = lead.kind;
    title = `${lead.name} ${{ laeuft: 'läuft', pause: 'pausiert', start: 'startet später' }[lead.phase]}${lead.left !== null && lead.phase === 'laeuft' ? ` · noch ${duration(lead.left)}` : ''}`;
  } else {
    title = !items.length ? 'Obergeschoss' : silent.length ? 'Keine Wäsche gemeldet' : 'Keine Wäsche läuft';
  }
  for (const x of silent) sub.push(`${x.name} meldet sich nicht`);
  for (const x of runs) if (x !== lead) sub.push(about(x));
  if (lead) for (const x of done) sub.push(`${x.name} fertig`);
  const lows = devs.washer ? idos(states, devs.washer.roles).filter((f) => f.low).map((f) => f.name) : [];
  if (lows.length) sub.push(`${lows.join(' und ')} nachfüllen`);
  const lit = rooms.filter((r) => roomState(states, r).on).map((r) => r.name);
  if (lit.length) sub.push(`Licht an: ${lit.join(', ')}`);
  else if (rooms.some((r) => roomState(states, r).lightOk)) sub.push('Alle Lichter aus');
  const finishes = runs.filter((x) => x.finish).map((x) => ({ kind: x.kind, name: x.name, time: hhmm(x.finish) }));
  return { title, sub: sub.join(' · '), level, finishes };
}

/** Programmschlüssel lesbar machen, falls Home Assistant keine Übersetzung liefert. */
function humanize(key) {
  let s = String(key || '');
  if (s.includes('_program_')) s = s.slice(s.lastIndexOf('_program_') + 9);
  else if (s.includes('_enum_type_')) s = s.slice(s.indexOf('_enum_type_') + 11).replace(/^(temperature|spin_speed|vario_perfect|drying_target)_/, '');
  s = s.replace(/^(g_c_|r_p_m_)/, '').replace(/_/g, ' ');
  return s.replace(/^\w/, (c) => c.toUpperCase());
}

/** Sekunden bis zu einer Wunsch-Endzeit (heute oder morgen). */
function finishInSeconds(target, now) {
  if (!target) return 0;
  const [h, m] = String(target).split(':').map(Number);
  const t = new Date(now);
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return Math.round((t - now) / 1000);
}

/** Endzeit um Schritte von 30 Minuten verschieben; null = so schnell wie möglich. */
function stepFinish(current, dir, now) {
  const base = current ? (() => { const [h, m] = current.split(':').map(Number); return h * 60 + m; })() : Math.ceil((now.getHours() * 60 + now.getMinutes() + 60) / 30) * 30 - (dir > 0 ? 30 : 0);
  if (!current && dir < 0) return null;
  let v = base + dir * 30;
  v = ((v % 1440) + 1440) % 1440;
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

/** Daten für den Dienst home_connect.set_program_and_options beim Start aus dem Fenster. */
function startData(kind, deviceId, choice, now) {
  const d = { device_id: deviceId, affects_to: 'active_program', program: choice.program };
  if (kind === 'washer') {
    if (choice.temperature) d.laundry_care_washer_option_temperature = choice.temperature;
    if (choice.spin) d.laundry_care_washer_option_spin_speed = choice.spin;
    if (choice.vario) d.laundry_care_common_option_vario_perfect = choice.vario;
  }
  if (kind === 'dryer' && choice.drying_target) d.laundry_care_dryer_option_drying_target = choice.drying_target;
  const sec = finishInSeconds(choice.finish, now);
  if (sec) d.b_s_h_common_option_finish_in_relative = sec;
  return d;
}

/** Auswahl-Optionen fürs Fenster: US-Varianten (ul_…) weglassen, sie doppeln die europäischen. */
function cleanOptions(opts) {
  const list = (opts || []).filter((o) => !/_ul_/.test(String(o)));
  return list.length ? list : opts || [];
}

/** Anzeige kürzen: „40 °C Kleidung“ → „40 °C“. */
const shortLabel = (t) => String(t || '').replace(/\s*Kleidung$/i, '').replace(/ perfect$/i, '');


const VERSION = '0.1.1';
const DESIGN_W = 1280;
const DESIGN_H = 1024;

// ---------- Symbole (Linien, wie im Entwurf) ----------

const P = {
  washer: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M7 5h.01M10 5h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  power: '<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  door: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  temp: '<path d="M10 13.5V5a2 2 0 0 1 4 0v8.5a4.5 4.5 0 1 1-4 0z"/><path d="M12 9v8"/>',
  spin: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3v4h-4"/><circle cx="12" cy="12" r="2"/>',
  leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-13 14M5 21c1-5 4-8 8-10"/>',
  shirt: '<path d="M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0z"/>',
  remote: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01M10 6h4"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const ic = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TONE = { washer: 'ink', dryer: 'good' };

// ---------- Aussehen: dieselben Farben, Schrift und Abstände wie die anderen Wall-Panel-Karten ----------

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B}
*{box-sizing:border-box;margin:0}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:112px minmax(0,1fr) 186px;background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.stage.norooms{grid-template-rows:112px minmax(0,1fr)}
.c{background:var(--card);border-radius:12px;padding:16px;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;position:relative}
h3{font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:8px;min-height:22px;white-space:nowrap}
h3 .r{margin-left:auto;letter-spacing:0;text-transform:none}
h4{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);margin:14px 0 8px}
.num{font-variant-numeric:tabular-nums}
.mu{color:var(--muted)}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;border:0;background:none;padding:0}
.pill{font-size:12px;font-weight:600;padding:3px 10px;border-radius:20px;background:var(--inner);color:var(--muted);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.pill .dot{width:8px;height:8px;border-radius:50%;background:currentColor}
.pill.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.pill.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.pill.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.pill.ink{color:var(--text)}
.btn{height:46px;border:1.5px solid var(--border);border-radius:10px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px;font-weight:600;color:var(--text);background:var(--card);flex:1;white-space:nowrap}
.btn.dark{background:var(--text);color:var(--card);border-color:var(--text)}
.btn[disabled]{opacity:.4;cursor:default}
.btn.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 55%,transparent)}
.row{display:flex;gap:8px}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.chip{height:38px;border-radius:9px;background:var(--inner);display:flex;align-items:center;padding:0 12px;font-size:13.5px;font-weight:600;color:var(--text);gap:8px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip span{overflow:hidden;text-overflow:ellipsis}
.chip.c{justify-content:center}
.chip.on{background:var(--text);color:var(--card)}
.chip.on.good{background:var(--good);color:var(--card)}
.chip[disabled]{opacity:.55;cursor:default}
.note{font-size:12px;color:var(--muted);margin-top:8px}
.list{margin-top:auto}
.top{margin:6px 0 2px;border-bottom:1px solid var(--line)}
.it{display:flex;align-items:center;gap:12px;height:44px;border-top:1px solid var(--line)}
.it:first-child{border-top:0}
.it .ic{width:34px;height:34px;border-radius:9px;background:var(--inner);display:grid;place-items:center;color:var(--muted);flex:none}
.it .ic.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.it .ic.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.it .n{font-size:15px;font-weight:600;white-space:nowrap}
.it .s{font-size:12px;color:var(--muted);white-space:nowrap}
.it .v{margin-left:auto;font-size:14px;font-weight:700;text-align:right;white-space:nowrap}
.tg{margin-left:auto;width:48px;height:28px;border-radius:14px;background:var(--line);position:relative;flex:none}
.tg::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:left .15s}
.tg.on{background:var(--good)}.tg.on::after{left:23px}
.tg[disabled]{opacity:.45}
.tg.wait{animation:wait 1s ease-in-out infinite}
@keyframes wait{50%{opacity:.5}}
.step{margin-left:auto;display:flex;align-items:center;gap:6px}
.step button{width:36px;height:36px;border:1.5px solid var(--border);border-radius:9px;display:grid;place-items:center;font-size:18px;font-weight:600;color:var(--text)}
.step span{min-width:64px;text-align:center;font-size:16px;font-weight:700}
.bar{flex:none;height:14px;border-radius:7px;background:var(--inner);overflow:hidden}
.bar i{display:block;height:100%;border-radius:7px;background:var(--text)}
.bar.good i{background:var(--good)}

/* Kopf */
.head{grid-column:1 / -1;flex-direction:row;align-items:center;gap:22px;padding:0 24px}
.badge{width:64px;height:64px;border-radius:14px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--good) 15%,transparent);color:var(--good)}
.badge svg.i{width:34px;height:34px}
.head[data-level="bad"] .badge{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.head[data-level="washer"] .badge,.head[data-level="calm"] .badge{background:var(--inner);color:var(--text)}
.ttl{font-size:30px;font-weight:800;letter-spacing:-.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{font-size:14px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htxt{min-width:0;flex:1}
.fin{flex:none;max-width:600px;height:80px;background:var(--inner);border-radius:10px;padding:10px 14px}
.fin h3{min-height:16px;font-size:11px}
.fin .fl{display:flex;gap:10px;margin-top:8px}
.fin .f{background:var(--card);border-radius:8px;padding:6px 10px;display:flex;align-items:center;gap:10px;min-width:170px}
.fin .f b{margin-left:auto;font-size:17px}

/* Gerät */
.hero{display:flex;align-items:center;gap:24px;margin-top:14px;height:190px;flex:none}
.hero > svg{flex:none}
.hero .r{flex:1;min-width:0}
.hero .k{font-size:13px;color:var(--muted)}
.hero .big{font-size:26px;font-weight:800;letter-spacing:-.2px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hero .fz{font-size:15px;color:var(--muted);margin-top:8px}
.hero .fz b{font-size:22px;font-weight:800;color:var(--text)}
.hero .row{margin-top:16px}
.alarm{display:flex;align-items:center;gap:12px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px;flex:none}
.tile{height:62px;border-radius:10px;background:var(--inner);padding:0 12px;display:flex;align-items:center;gap:10px;min-width:0}
.tile svg.i{width:24px;height:24px;color:var(--muted)}
.tile div{min-width:0}
.tile small{display:block;font-size:12px;color:var(--muted);white-space:nowrap}
.tile b{display:block;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile.good svg.i,.tile.good b{color:var(--good)}
.tile.low{background:color-mix(in srgb,var(--warn) 14%,transparent)}
.tile.low svg.i,.tile.low b{color:var(--warn)}
.tile.idle b{color:var(--muted)}
.dev .chips{grid-template-columns:repeat(4,minmax(0,1fr))}
.dev .chip{height:40px;font-size:13px;padding:0 10px}
.dev .foot{margin-top:auto;display:flex;align-items:center;gap:14px}
.dev .foot .btn{flex:none;padding:0 22px}
.dev .foot .mu{font-size:13px}

/* Räume */
.rooms{grid-column:1 / -1}
.rooms h3 button{height:28px;border-radius:8px;background:var(--inner);color:var(--text);font-size:12.5px;font-weight:600;padding:0 12px;letter-spacing:0;text-transform:none;margin-left:8px}
.rg{display:grid;gap:10px;margin-top:10px;flex:1;min-height:0}
.room{border-radius:10px;background:var(--inner);padding:10px 12px;display:flex;flex-direction:column;min-width:0}
.room.on{background:color-mix(in srgb,var(--accent) 20%,var(--card))}
.room.none{background:none;border:1.5px dashed var(--line)}
.room .n{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.room .s{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.room .act{display:flex;gap:6px;margin-top:auto}
.room .act button{height:44px;border-radius:9px;background:var(--card);display:flex;align-items:center;justify-content:center;gap:8px;flex:1;font-size:14px;font-weight:600;min-width:0}
.room .act button.on{background:var(--accent);color:#16202A}
.room .act button.wait{animation:wait 1s ease-in-out infinite}
.room .act button[disabled]{opacity:.45;cursor:default}

/* Fenster */
.over{color:var(--text);position:absolute;inset:0;background:rgba(10,14,18,.55);z-index:5;display:flex;align-items:center;justify-content:center}
.over[hidden]{display:none}
.pop{width:720px;max-height:960px;padding:22px 24px}
.pop h3{font-size:13px}
.pop .x{width:36px;height:36px;border-radius:9px;display:grid;place-items:center;color:var(--muted)}
.pop .progs{max-height:300px;overflow:auto;grid-template-columns:1fr 1fr 1fr}
.pop .opts{display:flex;gap:8px;flex-wrap:wrap}
.pop .opts .chip{flex:1 1 auto;min-width:84px;justify-content:center;overflow:visible;padding:0 14px}
.pop .foot{display:flex;gap:8px;margin-top:22px}
.pop .foot .btn:first-child{flex:none;width:160px}
.pop .warnline{margin-top:14px;font-size:13px;color:var(--warn);font-weight:600}
.toast{position:absolute;left:50%;bottom:28px;transform:translateX(-50%);background:var(--text);color:var(--card);padding:12px 18px;border-radius:10px;font-size:14px;font-weight:600;z-index:9;max-width:900px}
.toast[hidden]{display:none}
.toast.bad{background:var(--bad);color:#fff}
.missing{flex:1;display:grid;place-items:center;text-align:center;color:var(--muted);font-size:14px;padding:20px}
`;

class HaOgCard extends HTMLElement {
  setConfig(config) {
    if (config && config.devices !== undefined && (typeof config.devices !== 'object' || Array.isArray(config.devices))) {
      throw new Error('ha-og-card: "devices" muss eine Zuordnung sein, z. B. washer: Waschmaschine');
    }
    if (config && config.rooms !== undefined && (!Array.isArray(config.rooms) || config.rooms.some((r) => !r || !r.name))) {
      throw new Error('ha-og-card: "rooms" muss eine Liste sein, jeder Raum mit "name"');
    }
    this._config = { ...(config || {}) };
    this._devs = null;
    this._queue();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (!old || old.entities !== hass.entities || old.devices !== hass.devices || !this._devs) this._devs = null;
    if (this.isConnected && !this._root) this._build();
    this._queue();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._root) this._build();
    this._queue();
    this._timer = setInterval(() => this._queue(), 30000);
    if (typeof ResizeObserver !== 'undefined' && this._root && !this._ro) {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    if (this._ro) this._ro.disconnect();
    this._ro = null;
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(this._config.height || 'calc(100vh - var(--header-height, 56px))');
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage" id="stage"></div><div class="over" id="over" hidden></div><div class="toast" id="toast" hidden></div>`;
    this._root = this.shadowRoot;
    this._stage = this._root.getElementById('stage');
    this._over = this._root.getElementById('over');
    this._toastEl = this._root.getElementById('toast');
    this._root.addEventListener('click', (ev) => this._onClick(ev));
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h || !this._stage) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    const t = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
    this._stage.style.transform = t;
    this._over.style.cssText = `width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;transform:${t};inset:auto;left:0;top:0`;
    this._toastEl.style.transform = `translateX(-50%) scale(${Math.min(1.2, Math.max(0.8, k))})`;
  }

  _queue() {
    if (this._raf || !this._root) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      try {
        this._render();
      } catch (e) {
        console.error('ha-og-card:', e);
      }
    });
  }

  // ---------- Hilfen ----------

  _label(id, option) {
    const s = st(this._hass.states, id);
    const v = option === undefined ? (s && s.state) : option;
    if (v === null || v === undefined || v === '' || v === 'unknown' || v === 'unavailable') return '';
    try {
      if (s && this._hass.formatEntityState) {
        const t = this._hass.formatEntityState(s, v);
        if (t && t !== v) return t;
      }
    } catch (e) { /* ältere Home-Assistant-Versionen */ }
    return humanize(v);
  }

  _since(id) {
    const s = st(this._hass.states, id);
    return s ? hhmm(new Date(s.last_changed)) : '';
  }

  _on(id) {
    return val(this._hass.states, id) === 'on';
  }

  /** Wartet ein Schalter noch auf die Rückmeldung des Geräts? */
  _waiting(id) {
    const p = this._pending && this._pending[id];
    if (!p) return false;
    if (Date.now() > p.until || this._on(id) === p.want) { delete this._pending[id]; return false; }
    return true;
  }

  /** Angezeigter Zustand: der gewünschte, solange das Gerät noch nicht geantwortet hat. */
  _shown(id) {
    return this._waiting(id) ? this._pending[id].want : this._on(id);
  }

  _toast(text, bad = false) {
    const t = this._toastEl;
    t.textContent = text;
    t.className = `toast${bad ? ' bad' : ''}`;
    t.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, 5000);
  }

  async _call(domain, service, data, okText) {
    try {
      await this._hass.callService(domain, service, data);
      if (okText) this._toast(okText);
      return true;
    } catch (e) {
      this._toast(`Hat nicht geklappt: ${(e && e.message) || e}`, true);
      return false;
    }
  }

  _remoteOk(d) {
    const v = val(this._hass.states, d.roles.remote_start);
    return v === null || v === 'on';
  }

  _programs(kind, d) {
    const id = d.roles.active_program || d.roles.selected_program;
    const opts = ((st(this._hass.states, id) || {}).attributes || {}).options || [];
    const want = (this._config.programs || {})[kind];
    if (Array.isArray(want) && want.length) {
      const pick = want.map((w) => opts.find((o) => o === w || this._label(id, o).toLowerCase() === String(w).toLowerCase())).filter(Boolean);
      if (pick.length) return pick;
    }
    return opts.slice(0, kind === 'dryer' ? 12 : 8);
  }

  // ---------- Zeichnen ----------

  _render() {
    const h = this._hass;
    const c = this._config;
    if (!h || !this._stage) return;
    const dark = c.theme === 'dark' || (c.theme !== 'light' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (!this._devs) this._devs = findDevices(h, c);
    const devs = this._devs;
    const now = this._now ? this._now() : new Date();
    const rooms = c.rooms || [];
    this._stage.classList.toggle('norooms', !rooms.length);
    const ov = overview(devs, h.states, now, rooms);
    const badge = { done: 'check', calm: 'check', bad: 'info' }[ov.level] || 'washer';
    const html = `
      <div class="c head" data-level="${ov.level}"><div class="badge">${ic(badge)}</div>
        <div class="htxt"><div class="ttl">${esc(ov.title)}</div><div class="sub">${esc(ov.sub)}</div></div>
        ${ov.finishes.length ? `<div class="fin"><h3>Fertig um</h3><div class="fl">${ov.finishes.map((f) => `<div class="f"><span class="pill ${TONE[f.kind]}"><span class="dot"></span>${f.kind === 'washer' ? 'Wäsche' : 'Trockner'}</span><b class="num">${f.time}</b></div>`).join('')}</div></div>` : ''}
      </div>
      ${this._device('washer', devs.washer, now)}
      ${this._device('dryer', devs.dryer, now)}
      ${rooms.length ? this._rooms(rooms) : ''}`;
    // Nur bei Änderungen neu zeichnen, sonst geht ein Tipp verloren, wenn gerade ein anderer Sensor meldet.
    if (html !== this._html) {
      this._html = html;
      this._stage.innerHTML = html;
    }
    if (this._pop) this._renderPop();
    this._fit();
  }

  _missing(title) {
    return `<div class="c"><h3>${esc(title)}</h3><div class="missing">Kein passendes Gerät der Home-Connect-Integration gefunden.<br>In der Karte unter „devices“ den Gerätenamen eintragen.</div></div>`;
  }

  _pill(p, tone) {
    const cls = p === 'laeuft' || p === 'start' ? tone : p === 'fertig' ? 'good' : p === 'pause' || p === 'aktion' ? 'warn' : p === 'fehler' ? 'bad' : '';
    return `<span class="pill ${cls}">${cls ? '<span class="dot"></span>' : ''}${p === 'offline' ? 'Nicht verbunden' : PHASE_WORD[p]}</span>`;
  }

  _powerRow(id, silent) {
    if (!id) return '';
    const on = this._shown(id);
    const wait = this._waiting(id);
    const off = ['unavailable', 'unknown', null].includes(val(this._hass.states, id));
    const since = this._since(id);
    const sub = wait ? (on ? 'schaltet ein …' : 'schaltet aus …') : off ? (silent ? 'unbekannt' : 'aus oder ohne WLAN, am Gerät einschalten') : `${on ? 'an' : 'aus'}${since ? ` seit ${since}` : ''}`;
    return `<div class="it"><div class="ic ${on ? 'good' : ''}">${ic('power')}</div><div><div class="n">Strom</div><div class="s">${esc(sub)}</div></div>
      <button class="tg ${on ? 'on good' : ''} ${wait ? 'wait' : ''}" data-act="toggle" data-id="${id}" ${off ? 'disabled' : ''} aria-label="Strom"></button></div>`;
  }

  _tile(icon, name, value, tone = '') {
    return `<div class="tile ${value ? tone : 'idle'}">${ic(icon)}<div><small>${esc(name)}</small><b>${esc(value || '–')}</b></div></div>`;
  }

  _doorTile(id) {
    if (!id) return '';
    const v = val(this._hass.states, id);
    return this._tile('door', 'Tür', { open: 'offen', locked: 'verriegelt', closed: 'zu' }[v] || '');
  }

  /** Bullauge mit Fortschrittsring; in der Mitte die Restzeit bzw. der Zustand. */
  _drum(p, pr, left, tone) {
    const C = 2 * Math.PI * 84;
    const act = isActive(p);
    const done = p === 'fertig';
    const share = done ? 1 : act && pr !== null ? pr / 100 : 0;
    const col = done || tone === 'good' ? 'var(--good)' : 'var(--text)';
    const mid = act && left !== null ? (left < 60 ? `${left}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`) : '';
    const unit = left !== null && left < 60 ? 'Min. übrig' : 'Std. übrig';
    const holes = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * 2 * Math.PI;
      return `<circle cx="${(95 + 59 * Math.cos(a)).toFixed(1)}" cy="${(95 + 59 * Math.sin(a)).toFixed(1)}" r="2.6"/>`;
    }).join('');
    const center = mid
      ? `<text x="95" y="104" text-anchor="middle" font-size="38" font-weight="800" fill="var(--text)" class="num">${mid}</text><text x="95" y="124" text-anchor="middle" font-size="12.5" fill="var(--muted)">${unit}</text>`
      : done
        ? '<path d="m74 96 15 15 28-31" fill="none" stroke="var(--good)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
        : `<text x="95" y="101" text-anchor="middle" font-size="18" font-weight="700" fill="var(--muted)">${p === 'offline' ? '–' : p === 'aktion' ? 'Ansehen' : p === 'start' ? 'Wartet' : PHASE_WORD[p]}</text>`;
    return `<svg width="190" height="190" viewBox="0 0 190 190" font-family="Inter,Roboto,sans-serif" aria-hidden="true">
      <circle cx="95" cy="95" r="84" fill="none" stroke="var(--inner)" stroke-width="13"/>
      ${share > 0 ? `<circle cx="95" cy="95" r="84" fill="none" stroke="${col}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - share)).toFixed(1)}" transform="rotate(-90 95 95)"/>` : ''}
      <circle cx="95" cy="95" r="69" fill="var(--inner)"/><g fill="var(--border)" opacity="${act ? 1 : 0.6}">${holes}</g>
      <circle cx="95" cy="95" r="49" fill="var(--card)"/>${center}</svg>`;
  }

  _device(kind, d, now) {
    if (!d) return (this._config.devices || {})[kind] === false ? '<div></div>' : this._missing(kind === 'washer' ? 'Waschmaschine' : 'Trockner');
    const s = this._hass.states;
    const r = d.roles;
    const p = phase(s, r);
    const act = isActive(p);
    const pr = progress(s, r);
    const fin = act ? finishTime(s, r) : null;
    const left = minutesLeft(fin, now);
    const tone = TONE[kind];
    const offline = p === 'offline';
    const silent = noData(s, r);
    const canReload = offline && r.state && (this._hass.user || {}).is_admin !== false;
    const reloading = Date.now() < (this._reloadUntil || 0);
    const prog = this._label(r.active_program) || this._label(r.selected_program);
    const ok = this._remoteOk(d);
    const line = silent ? `Home Assistant bekommt nichts vom Gerät, es kann trotzdem laufen.${canReload ? '' : ' Integration Home Connect neu laden.'}`
      : offline ? `Meldet sich, sobald ${kind === 'dryer' ? 'er' : 'sie'} eingeschaltet ist`
      : fin ? `fertig um <b class="num">${hhmm(fin)}</b>`
        : p === 'fertig' ? `fertig seit <b class="num">${this._since(r.state)}</b>`
          : act ? PHASE_WORD[p] : ok ? 'kann vom Panel gestartet werden' : 'Fernstart am Gerät einschalten, dann geht Starten von hier';
    const more = p === 'laeuft' ? [pr !== null ? `${Math.round(pr)} % geschafft` : '', `läuft seit ${this._since(r.state)}`].filter(Boolean).join(' · ') : p === 'fertig' ? 'Wäsche rausnehmen' : '';
    const vario = val(s, r.vario);
    const tiles = kind === 'washer'
      ? [
        r.temperature ? this._tile('temp', 'Temperatur', shortLabel(this._label(r.temperature))) : '',
        r.spin ? this._tile('spin', 'Schleudern', shortLabel(this._label(r.spin))) : '',
        r.vario ? this._tile('leaf', 'VarioPerfect', /_off$/.test(vario) ? 'aus' : shortLabel(this._label(r.vario))) : '',
        ...idos(s, r).map((f) => this._tile('drop', f.dose ? `${f.name} · ${f.dose}` : f.name, f.low ? 'nachfüllen' : f.known ? 'ok' : '', f.low ? 'low' : 'good')),
        this._doorTile(r.door),
      ]
      : [
        r.drying_target ? this._tile('shirt', 'Trocknungsziel', this._label(r.drying_target)) : '',
        this._doorTile(r.door),
        r.remote_start ? this._tile('remote', 'Fernstart', offline ? '' : ok ? 'an' : 'aus', ok ? 'good' : '') : '',
      ];
    const progId = r.selected_program || r.active_program;
    const cur = act ? val(s, r.active_program) : val(s, r.selected_program);
    const progs = this._programs(kind, d);
    const armed = this._armed && this._armed.id === r.stop && Date.now() < this._armed.until;
    return `<div class="c dev">
      <h3>${esc(d.name)}<span class="r">${this._pill(p, tone)}</span></h3>
      <div class="top">${this._powerRow(r.power, silent)}</div>
      <div class="hero">${this._drum(p, pr, left, tone)}
        <div class="r"><div class="k">${offline ? 'Zustand' : act || p === 'fertig' ? 'Programm' : 'Ausgewählt'}</div><div class="big">${esc(silent ? 'Keine Daten' : offline ? 'Nicht verbunden' : prog || 'keins')}</div>
          <div class="fz">${line}</div>${more ? `<div class="k" style="margin-top:4px">${more}</div>` : ''}
          ${canReload ? `<div class="row"><button class="btn" data-act="reload" data-id="${r.state}" ${reloading ? 'disabled' : ''}>${ic('spin')}${reloading ? 'Verbindet neu …' : 'Neu verbinden'}</button></div>` : ''}
          ${act ? `<div class="row">
            ${r.pause && p === 'laeuft' ? `<button class="btn dark" data-act="press" data-id="${r.pause}">${ic('pause')}Pause</button>` : ''}
            ${r.resume && p === 'pause' ? `<button class="btn dark" data-act="press" data-id="${r.resume}">${ic('play')}Weiter</button>` : ''}
            ${r.stop ? `<button class="btn bad" data-act="press" data-id="${r.stop}" data-confirm="1">${ic('stop')}${armed ? 'Wirklich stoppen?' : 'Stopp'}</button>` : ''}</div>` : ''}
        </div></div>
      <div class="tiles">${tiles.join('')}</div>
      ${progs.length ? `<h4>Programme</h4><div class="chips">${progs.map((o) => `<button class="chip ${o === cur ? `on ${tone}` : ''}" data-act="pop" data-kind="${kind}" data-opt="${esc(o)}"><span>${esc(this._label(progId, o))}</span></button>`).join('')}</div>` : ''}
      <div class="foot"><button class="btn" data-act="pop" data-kind="${kind}">${act ? 'Einstellungen ansehen' : 'Einstellen und starten'}</button></div></div>`;
  }

  _rooms(rooms) {
    const s = this._hass.states;
    const list = rooms.map((r) => ({ ...r, z: roomState(s, r) }));
    const covers = list.flatMap((r) => r.z.covers);
    const lit = list.some((r) => r.z.on);
    return `<div class="c rooms"><h3>${esc(this._config.rooms_title || 'Licht und Rollos')}<span class="r">
        ${lit ? '<button data-act="lightsoff">Alle Lichter aus</button>' : ''}
        ${covers.length > 1 ? '<button data-act="covers" data-svc="open_cover">Alle Rollos auf</button><button data-act="covers" data-svc="close_cover">Alle Rollos zu</button>' : ''}</span></h3>
      <div class="rg" style="grid-template-columns:repeat(${list.length},minmax(0,1fr))">${list.map((r, i) => {
    const z = r.z;
    const none = !z.lights.length && !z.covers.length;
    const wait = z.lights.some((id) => this._waiting(id));
    const on = z.lights.some((id) => this._shown(id));
    return `<div class="room ${none ? 'none' : ''} ${on ? 'on' : ''}"><div class="n">${esc(r.name)}</div><div class="s">${esc(z.text)}</div>
        ${none ? '' : `<div class="act">
          ${z.lights.length ? `<button class="${on ? 'on' : ''} ${wait ? 'wait' : ''}" data-act="light" data-room="${i}" ${z.lightOk ? '' : 'disabled'} aria-label="Licht ${esc(r.name)}">${ic('bulb')}${z.covers.length ? '' : on ? 'Ausschalten' : 'Einschalten'}</button>` : ''}
          ${z.covers.length ? [['open_cover', 'up', 'auf'], ['stop_cover', 'stop', 'Stopp'], ['close_cover', 'down', 'zu']].map(([svc, icon, word]) => `<button data-act="covers" data-room="${i}" data-svc="${svc}" ${z.coverOk ? '' : 'disabled'} aria-label="Rollo ${esc(r.name)} ${word}">${ic(icon)}</button>`).join('') : ''}</div>`}</div>`;
  }).join('')}</div></div>`;
  }

  async _switchLights(ids, want) {
    this._pending = { ...(this._pending || {}) };
    for (const id of ids) this._pending[id] = { want, until: Date.now() + 8000 };
    this._queue();
    setTimeout(() => this._queue(), 8100);
    const ok = await this._call('homeassistant', want ? 'turn_on' : 'turn_off', { entity_id: ids });
    if (!ok) { for (const id of ids) delete this._pending[id]; this._queue(); }
  }

  // ---------- Fenster für Waschmaschine und Trockner ----------

  _openPop(kind, program) {
    const d = this._devs[kind];
    if (!d) return;
    const s = this._hass.states;
    const r = d.roles;
    const progId = r.selected_program || r.active_program;
    this._pop = {
      kind,
      program: program || this._known(r.active_program) || this._known(progId),
      temperature: this._known(r.temperature),
      spin: this._known(r.spin),
      vario: this._known(r.vario),
      drying_target: this._known(r.drying_target),
      finish: null,
    };
    if (program && program !== this._known(progId)) this._clearOptions();
    this._renderPop();
  }

  /** Anderes Programm: Optionen offen lassen, dann gelten die Vorgaben des Programms (Wolle verträgt z. B. keine 1400 U/min). */
  _clearOptions() {
    Object.assign(this._pop, { temperature: null, spin: null, vario: null, drying_target: null });
  }

  _known(id) {
    const v = val(this._hass.states, id);
    return v === 'unknown' || v === 'unavailable' ? null : v;
  }

  _optRow(title, id, key) {
    const opts = cleanOptions(((st(this._hass.states, id) || {}).attributes || {}).options);
    if (!id || !opts.length) return '';
    return `<h4>${esc(title)}${this._pop[key] ? '' : ' · Vorgabe des Programms'}</h4><div class="opts">${opts.map((o) => `<button class="chip ${this._pop[key] === o ? 'on' : ''}" data-act="popset" data-key="${key}" data-opt="${esc(o)}">${esc(shortLabel(this._label(id, o)))}</button>`).join('')}</div>`;
  }

  _renderPop() {
    const pop = this._pop;
    const d = this._devs[pop.kind];
    if (!d) { this._pop = null; this._over.hidden = true; return; }
    const r = d.roles;
    const s = this._hass.states;
    const p = phase(s, r);
    const progId = r.selected_program || r.active_program;
    const progs = ((st(s, progId) || {}).attributes || {}).options || [];
    const ok = this._remoteOk(d);
    const busy = isActive(p);
    const offline = p === 'offline';
    const status = busy ? `${PHASE_WORD[p]}` : `${PHASE_WORD[p]}${r.remote_start ? ` · Fernstart ${ok ? 'an' : 'aus'}` : ''}`;
    this._over.hidden = false;
    this._over.innerHTML = `<div class="c pop">
      <h3>${esc(d.name)}<span class="r" style="display:flex;gap:10px;align-items:center"><span class="pill ${ok && !busy && !offline ? 'good' : 'warn'}"><span class="dot"></span>${esc(offline ? 'Nicht verbunden' : status)}</span><button class="x" data-act="popclose" aria-label="Schließen">${ic('close')}</button></span></h3>
      ${progs.length ? `<h4>Programm</h4><div class="chips progs">${progs.map((o) => `<button class="chip ${pop.program === o ? 'on' : ''}" data-act="popset" data-key="program" data-opt="${esc(o)}"><span>${esc(this._label(progId, o))}</span></button>`).join('')}</div>` : ''}
      ${pop.kind === 'washer' ? this._optRow('Temperatur', r.temperature, 'temperature') + this._optRow('Schleudern', r.spin, 'spin') + this._optRow('VarioPerfect', r.vario, 'vario') : this._optRow('Trocknungsziel', r.drying_target, 'drying_target')}
      <h4>Fertig um</h4>
      <div class="alarm"><div class="step" style="margin:0"><button data-act="popfin" data-d="-1">−</button><span class="num" style="font-size:26px;min-width:120px">${pop.finish || 'sofort'}</span><button data-act="popfin" data-d="1">+</button></div>
        <div class="mu">${pop.finish ? 'Gerät startet so, dass es dann fertig ist' : 'so schnell wie möglich'}</div></div>
      ${offline ? `<div class="warnline">${esc(d.name)} ist nicht verbunden. Am Gerät einschalten, dann kann es hier starten.</div>` : busy ? `<div class="warnline">Läuft gerade. Ein neues Programm geht erst, wenn dieses fertig oder gestoppt ist.</div>` : !ok ? `<div class="warnline">Fernstart ist aus: am Gerät „Fernstart“ einschalten, dann hier starten.</div>` : ''}
      <div class="foot"><button class="btn" data-act="popclose">Abbrechen</button>
        ${busy && r.pause && p === 'laeuft' ? `<button class="btn" data-act="press" data-id="${r.pause}">${ic('pause')}Pause</button>` : ''}
        ${busy && r.resume && p === 'pause' ? `<button class="btn dark" data-act="press" data-id="${r.resume}">${ic('play')}Weiter</button>` : ''}
        ${busy && r.stop ? `<button class="btn bad" data-act="press" data-id="${r.stop}" data-confirm="1">${ic('stop')}${this._armed && this._armed.id === r.stop && Date.now() < this._armed.until ? 'Wirklich stoppen?' : 'Stopp'}</button>` : ''}
        ${busy ? '' : `<button class="btn dark" data-act="popstart" ${offline || !ok || !pop.program ? 'disabled' : ''}>${ic('play')}Starten${pop.finish ? ` · fertig ${pop.finish}` : ''}</button>`}</div>
    </div>`;
  }

  async _popStart() {
    const pop = this._pop;
    const d = this._devs[pop.kind];
    if (!d || !d.device_id) { this._toast('Gerät nicht gefunden', true); return; }
    if (d.roles.power && val(this._hass.states, d.roles.power) === 'off') {
      if (!(await this._call('switch', 'turn_on', { entity_id: d.roles.power }))) return;
      await new Promise((res) => setTimeout(res, 3000));
    }
    const ok = await this._call('home_connect', 'set_program_and_options', startData(pop.kind, d.device_id, pop, new Date()), `${d.name} gestartet`);
    if (ok) { this._pop = null; this._over.hidden = true; }
  }

  // ---------- Bedienung ----------

  _onClick(ev) {
    const el = ev.composedPath().find((n) => n.dataset && n.dataset.act);
    if (!el || el.disabled) return;
    const a = el.dataset.act;
    const id = el.dataset.id;
    const s = this._hass.states;
    if (a === 'toggle') {
      const dom = id.split('.')[0];
      const want = !this._shown(id);
      // Home Connect antwortet über die Cloud oft erst nach einigen Sekunden: Schalter sofort umlegen und „schaltet …“ zeigen.
      this._pending = { ...(this._pending || {}), [id]: { want, until: Date.now() + 20000 } };
      this._queue();
      setTimeout(() => this._queue(), 20100);
      this._call(dom, want ? 'turn_on' : 'turn_off', { entity_id: id }).then((ok) => { if (!ok) { delete this._pending[id]; this._queue(); } });
    } else if (a === 'press') {
      if (el.dataset.confirm && !(this._armed && this._armed.id === id && Date.now() < this._armed.until)) {
        this._armed = { id, until: Date.now() + 4000 };
        this._queue();
        if (this._pop) this._renderPop();
        setTimeout(() => { this._queue(); }, 4100);
        return;
      }
      this._armed = null;
      this._call('button', 'press', { entity_id: id }, 'Gesendet, das Gerät reagiert in ein paar Sekunden');
    } else if (a === 'reload') {
      // Lädt die ganze Integration Home Connect neu; die Werte kommen nach einigen Sekunden zurück.
      this._reloadUntil = Date.now() + 30000;
      this._queue();
      setTimeout(() => this._queue(), 30100);
      this._call('homeassistant', 'reload_config_entry', { entity_id: id }, 'Home Connect wird neu geladen, das dauert etwa eine Minute').then((ok) => { if (!ok) { this._reloadUntil = 0; this._queue(); } });
    } else if (a === 'light') {
      const z = roomState(s, this._config.rooms[el.dataset.room]);
      this._switchLights(z.lights, !z.lights.some((x) => this._shown(x)));
    } else if (a === 'lightsoff') {
      this._switchLights(this._config.rooms.flatMap((r) => roomState(s, r).lights).filter((x) => this._on(x)), false);
    } else if (a === 'covers') {
      const rooms = el.dataset.room === undefined ? this._config.rooms : [this._config.rooms[el.dataset.room]];
      this._call('cover', el.dataset.svc, { entity_id: rooms.flatMap((r) => roomState(s, r).covers) });
    } else if (a === 'pop') {
      this._openPop(el.dataset.kind, el.dataset.opt);
    } else if (a === 'popclose') {
      this._pop = null;
      this._over.hidden = true;
    } else if (a === 'popset') {
      if (el.dataset.key === 'program' && this._pop.program !== el.dataset.opt) this._clearOptions();
      this._pop[el.dataset.key] = el.dataset.opt;
      this._renderPop();
    } else if (a === 'popfin') {
      this._pop.finish = stepFinish(this._pop.finish, Number(el.dataset.d), new Date());
      this._renderPop();
    } else if (a === 'popstart') {
      this._popStart();
    }
  }

  static getStubConfig() {
    return { theme: 'auto' };
  }
}

if (!customElements.get('ha-og-card')) {
  customElements.define('ha-og-card', HaOgCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-og-card',
    name: 'ha-og-card',
    description: 'Obergeschoss: Waschmaschine und Trockner (Home Connect) im Detail, dazu Licht und Rollos je Raum.',
  });
  console.info(`%c ha-og-card ${VERSION} `, 'background:#1E9E7A;color:#fff;border-radius:3px');
}

})();
