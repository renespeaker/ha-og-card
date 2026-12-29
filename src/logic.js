// Reine Logik ohne DOM: Geräte und Entitäten der Home-Connect-Integration finden, Zustände deuten, Texte bauen.

/** Rolle → [Domäne, translation_key …] der Home-Connect-Entitäten. */
export const ROLES = {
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

export const KINDS = ['washer', 'dryer'];
export const KIND_NAMES = { washer: 'Waschmaschine', dryer: 'Trockner' };
const PROGRAM_PREFIX = { washer: 'laundry_care_washer_program', dryer: 'laundry_care_dryer_program' };

/** Entitäten eines Geräts nach Rolle ordnen (über den translation_key aus der Entitäts-Registry). */
export function mapRoles(entries) {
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
export function guessKind(roles, states, device) {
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
export function findDevices(hass, config = {}) {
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
export const st = (states, id) => (id && states[id]) || null;
export const val = (states, id) => { const s = st(states, id); return s ? s.state : null; };
const live = (v) => v !== null && v !== 'unavailable' && v !== 'unknown';

/** Betriebszustand in Kurzform: aus, bereit, laeuft, pause, start (verzögert), fertig, fehler, offline. */
export function phase(states, roles) {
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
export const noData = (states, roles) => phase(states, roles) === 'offline' && val(states, roles.connected) !== 'off';
export const PHASE_WORD = { offline: 'Offline', laeuft: 'Läuft', pause: 'Pause', start: 'Startet später', aktion: 'Bitte ansehen', fertig: 'Fertig', fehler: 'Fehler', aus: 'Aus', bereit: 'Bereit' };
export const isActive = (p) => ['laeuft', 'pause', 'start', 'aktion'].includes(p);

export function progress(states, roles) {
  const v = Number(val(states, roles.progress));
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
}

export function finishTime(states, roles) {
  const v = val(states, roles.finish);
  if (!live(v)) return null;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : t;
}

export function minutesLeft(finish, now) {
  if (!finish) return null;
  return Math.max(0, Math.round((finish - now) / 60000));
}

export const pad = (n) => String(n).padStart(2, '0');
export function hhmm(d) {
  if (!d) return '';
  const t = d instanceof Date ? d : new Date(d);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** „18 Min.“, „1 Std. 05 Min.“ */
export function duration(min) {
  if (min === null || min === undefined) return '';
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std. ${pad(min % 60)} Min.`;
}

/** Ereignis-Sensor (confirmed/off/present): ist der Hinweis gerade aktiv? */
export const alertOn = (states, id) => ['present', 'confirmed'].includes(val(states, id));

/** i-Dos-Behälter der Waschmaschine: Füllstand und eingestellte Menge. */
export function idos(states, roles) {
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
export function roomState(states, room) {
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
export function overview(devs, states, now, rooms = []) {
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
export function humanize(key) {
  let s = String(key || '');
  if (s.includes('_program_')) s = s.slice(s.lastIndexOf('_program_') + 9);
  else if (s.includes('_enum_type_')) s = s.slice(s.indexOf('_enum_type_') + 11).replace(/^(temperature|spin_speed|vario_perfect|drying_target)_/, '');
  s = s.replace(/^(g_c_|r_p_m_)/, '').replace(/_/g, ' ');
  return s.replace(/^\w/, (c) => c.toUpperCase());
}

/** Sekunden bis zu einer Wunsch-Endzeit (heute oder morgen). */
export function finishInSeconds(target, now) {
  if (!target) return 0;
  const [h, m] = String(target).split(':').map(Number);
  const t = new Date(now);
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return Math.round((t - now) / 1000);
}

/** Endzeit um Schritte von 30 Minuten verschieben; null = so schnell wie möglich. */
export function stepFinish(current, dir, now) {
  const base = current ? (() => { const [h, m] = current.split(':').map(Number); return h * 60 + m; })() : Math.ceil((now.getHours() * 60 + now.getMinutes() + 60) / 30) * 30 - (dir > 0 ? 30 : 0);
  if (!current && dir < 0) return null;
  let v = base + dir * 30;
  v = ((v % 1440) + 1440) % 1440;
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

/** Daten für den Dienst home_connect.set_program_and_options beim Start aus dem Fenster. */
export function startData(kind, deviceId, choice, now) {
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
export function cleanOptions(opts) {
  const list = (opts || []).filter((o) => !/_ul_/.test(String(o)));
  return list.length ? list : opts || [];
}

/** Anzeige kürzen: „40 °C Kleidung“ → „40 °C“. */
export const shortLabel = (t) => String(t || '').replace(/\s*Kleidung$/i, '').replace(/ perfect$/i, '');
