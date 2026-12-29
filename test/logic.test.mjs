import test from 'node:test';
import assert from 'node:assert/strict';
import { findDevices, phase, noData, idos, roomState, overview, startData, cleanOptions } from '../src/logic.js';
import { scene, NOW, ROOMS_NOW, ROOMS_LATER } from './fixture.mjs';

const view = (name, rooms = []) => { const h = scene(name); const d = findDevices(h, {}); return { h, d, ov: overview(d, h.states, NOW, rooms) }; };

test('Findet Waschmaschine und Trockner, nicht den Geschirrspüler', () => {
  for (const n of ['laeuft', 'aus']) {
    const { d } = view(n);
    assert.deepEqual(Object.keys(d).sort(), ['dryer', 'washer']);
    assert.equal(d.washer.device_id, 'wm');
    assert.equal(d.dryer.roles.drying_target, 'select.trockner_trocknungsziel');
  }
});

test('Gerät ausblenden und Entität vorgeben', () => {
  const d = findDevices(scene(), { devices: { dryer: false, washer: { device: 'waschmaschine', entities: { door: 'sensor.x' } } } });
  assert.equal(d.dryer, undefined);
  assert.equal(d.washer.roles.door, 'sensor.x');
});

test('Kopfzeile: beide laufen', () => {
  const { ov } = view('laeuft', ROOMS_NOW);
  assert.equal(ov.title, 'Waschmaschine läuft · noch 53 Min.');
  assert.equal(ov.sub, 'Trockner bis 21:50 · i-Dos 2 nachfüllen · Licht an: Kind 1');
  assert.deepEqual(ov.finishes.map((f) => f.time), ['21:05', '21:50']);
});

test('Kopfzeile: Wäsche fertig, Trockner frei', () => {
  const { ov } = view('fertig');
  assert.equal(ov.title, 'Waschmaschine fertig');
  assert.match(ov.sub, /Trockner ist frei/);
});

test('Kopfzeile: Waschmaschine ohne Verbindung', () => {
  const { h, d, ov } = view('aus');
  assert.equal(phase(h.states, d.washer.roles), 'offline');
  assert.equal(ov.title, 'Keine Wäsche läuft');
  assert.doesNotMatch(ov.sub, /nachfüllen/);
});

test('Waschmaschine ohne Daten: nicht behaupten, dass nichts läuft', () => {
  const { h, d, ov } = view('stumm');
  assert.equal(d.washer.roles.connected, 'binary_sensor.waschmaschine_konnektivitat');
  assert.equal(noData(h.states, d.washer.roles), true);
  assert.equal(ov.title, 'Keine Wäsche gemeldet');
  assert.match(ov.sub, /Waschmaschine meldet sich nicht/);
  const aus = view('aus');
  assert.equal(noData(aus.h.states, aus.d.washer.roles), false);
  assert.doesNotMatch(aus.ov.sub, /meldet sich nicht/);
});

test('Fehler geht vor', () => {
  const h = scene('laeuft');
  h.states['sensor.trockner_betriebszustand'].state = 'actionrequired';
  const ov = overview(findDevices(h, {}), h.states, NOW);
  assert.equal(ov.title, 'Trockner: bitte ansehen');
  assert.match(ov.sub, /Waschmaschine bis 21:05/);
});

test('i-Dos mit Menge und Füllstand', () => {
  const { h, d } = view('laeuft');
  assert.deepEqual(idos(h.states, d.washer.roles).map((f) => [f.low, f.dose]), [[false, '55 mL'], [true, '30 mL']]);
  const aus = view('aus');
  assert.deepEqual(idos(aus.h.states, aus.d.washer.roles).map((f) => [f.known, f.dose]), [[false, ''], [false, '']]);
});

test('Räume', () => {
  const { states } = scene();
  assert.equal(roomState(states, ROOMS_LATER[0]).text, 'Licht an · Rollo 40 % offen');
  assert.equal(roomState(states, ROOMS_LATER[3]).text, 'Licht aus · Rollo offen');
  assert.equal(roomState(states, { name: 'Flur' }).text, 'noch kein Schalter');
  assert.equal(roomState(states, { name: 'X', light: 'light.fehlt', cover: 'cover.fehlt' }).text, 'Licht nicht erreichbar · Rollo nicht erreichbar');
});

test('Startdaten', () => {
  const w = startData('washer', 'wm', { program: 'p', temperature: 't', spin: 's', vario: null, finish: '22:12' }, NOW);
  assert.deepEqual(w, { device_id: 'wm', affects_to: 'active_program', program: 'p', laundry_care_washer_option_temperature: 't', laundry_care_washer_option_spin_speed: 's', b_s_h_common_option_finish_in_relative: 7200 });
  assert.equal(startData('dryer', 'tr', { program: 'p', drying_target: 'z' }, NOW).laundry_care_dryer_option_drying_target, 'z');
  assert.deepEqual(cleanOptions(['a_g_c_20', 'a_ul_cold']), ['a_g_c_20']);
});
