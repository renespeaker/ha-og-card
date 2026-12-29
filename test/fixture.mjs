// Beispieldaten: Aufbau der Entitäten wie in Home Connect, Zustände und Räume ausgedacht.
export const NOW = new Date('2026-12-27T20:12:00+01:00');
const at = (min) => new Date(NOW.getTime() + min * 60000).toISOString();
const W = 'laundry_care_washer_program_';
const D = 'laundry_care_dryer_program_';
const TEMP = 'laundry_care_washer_enum_type_temperature_';
const SPIN = 'laundry_care_washer_enum_type_spin_speed_';
const VP = 'laundry_care_common_enum_type_vario_perfect_';
const DT = 'laundry_care_dryer_enum_type_drying_target_';
const WP = ['cotton', 'cotton_cotton_eco', 'easy_care', 'mix', 'delicates_silk', 'wool', 'sensitive', 'super_153045_super_15', 'dark_wash', 'outdoor', 'shirts_blouses', 'auto_30', 'auto_40', 'curtains', 'drum_clean', 'mix_night_wash'].map((x) => W + x);
const DP = ['cotton', 'synthetic', 'mix', 'dessous', 'time_cold', 'time_warm', 'hygiene', 'super_40', 'towels', 'outdoor', 'pillow', 'blankets', 'business_shirts'].map((x) => D + x);

/** Anzeigenamen, wie sie sonst Home Assistant liefert. */
export const NAMES = {
  [`${W}cotton`]: 'Baumwolle', [`${W}cotton_cotton_eco`]: 'Baumwolle Eco', [`${W}easy_care`]: 'Pflegeleicht', [`${W}mix`]: 'Mix', [`${W}delicates_silk`]: 'Fein/Seide', [`${W}wool`]: 'Wolle', [`${W}sensitive`]: 'Sensitiv', [`${W}super_153045_super_15`]: 'Super 15', [`${W}dark_wash`]: 'Dunkle Wäsche', [`${W}outdoor`]: 'Outdoor', [`${W}shirts_blouses`]: 'Hemden/Blusen', [`${W}auto_30`]: 'Auto 30 °C', [`${W}auto_40`]: 'Auto 40 °C', [`${W}curtains`]: 'Gardinen', [`${W}drum_clean`]: 'Trommelreinigung', [`${W}mix_night_wash`]: 'Nachtwäsche',
  [`${D}cotton`]: 'Baumwolle', [`${D}synthetic`]: 'Pflegeleicht', [`${D}mix`]: 'Mix', [`${D}dessous`]: 'Dessous', [`${D}time_cold`]: 'Zeit kalt', [`${D}time_warm`]: 'Zeit warm', [`${D}hygiene`]: 'Hygiene', [`${D}super_40`]: 'Super 40', [`${D}towels`]: 'Handtücher', [`${D}outdoor`]: 'Outdoor', [`${D}pillow`]: 'Kissen', [`${D}blankets`]: 'Decken', [`${D}business_shirts`]: 'Business-Hemden',
  [`${TEMP}cold`]: 'Kalt', [`${SPIN}off`]: 'Aus', [`${VP}off`]: 'Aus', [`${VP}eco_perfect`]: 'Eco perfect', [`${VP}speed_perfect`]: 'Speed perfect',
  [`${DT}iron_dry`]: 'Bügeltrocken', [`${DT}cupboard_dry`]: 'Schranktrocken', [`${DT}cupboard_dry_plus`]: 'Schranktrocken plus',
};
for (const t of [20, 30, 40, 50, 60, 70, 80, 90]) NAMES[`${TEMP}g_c_${t}`] = `${t} °C`;
for (const t of [400, 600, 700, 800, 900, 1000, 1200, 1400, 1600]) NAMES[`${SPIN}r_p_m_${t}`] = `${t} U/min`;

export const ROOMS_NOW = [{ name: 'Kind 1', light: 'switch.kind_1' }, { name: 'Kind 2' }, { name: 'Flur' }, { name: 'Eltern' }, { name: 'Bad' }];
export const ROOMS_LATER = [
  { name: 'Kind 1', light: 'switch.kind_1', cover: 'cover.kind_1' },
  { name: 'Kind 2', light: 'switch.kind_2', cover: 'cover.kind_2' },
  { name: 'Flur', light: 'light.flur' },
  { name: 'Eltern', light: 'light.eltern', cover: ['cover.eltern_1', 'cover.eltern_2'] },
  { name: 'Bad', light: 'light.bad', cover: 'cover.bad' },
];

/** stumm = wie aus, aber auch die Konnektivität fehlt (Gerät kann laufen).
 * laeuft | fertig | aus (Waschmaschine offline, Trockner bereit, wie im Alltag) */
export function scene(name = 'laeuft') {
  const entities = {};
  const states = {};
  const add = (dev, id, key, state, attributes = {}, changed = -20) => {
    entities[id] = { entity_id: id, device_id: dev, platform: 'home_connect', translation_key: key };
    states[id] = { entity_id: id, state: String(state), attributes, last_changed: at(changed), last_updated: at(changed) };
  };
  const off = name === 'aus' || name === 'stumm';
  const run = name === 'laeuft';
  const w = (v) => (off ? 'unavailable' : v);
  add('wm', 'switch.waschmaschine_power', 'power', w('on'), {}, -72);
  add('wm', 'sensor.waschmaschine_betriebszustand', 'operation_state', w(run ? 'run' : 'finished'), {}, run ? -67 : -14);
  add('wm', 'sensor.waschmaschine_tur', 'door', w(run ? 'locked' : 'closed'));
  add('wm', 'sensor.waschmaschine_programm_fortschritt', 'program_progress', run ? 56 : 'unavailable');
  add('wm', 'sensor.waschmaschine_programm_endzeit', 'program_finish_time', run ? at(53) : 'unavailable');
  add('wm', 'select.waschmaschine_aktives_programm', 'active_program', run ? WP[0] : w('unknown'), { options: WP });
  add('wm', 'select.waschmaschine_ausgewahltes_programm', 'selected_program', w(WP[0]), { options: WP });
  add('wm', 'select.waschmaschine_temperatur', 'washer_temperature', w(`${TEMP}g_c_40`), { options: [...['cold', 'g_c_20', 'g_c_30', 'g_c_40', 'g_c_50', 'g_c_60', 'g_c_70', 'g_c_80', 'g_c_90'], 'ul_cold', 'ul_warm'].map((x) => TEMP + x) });
  add('wm', 'select.waschmaschine_schleuderdrehzahl', 'spin_speed', w(`${SPIN}r_p_m_1400`), { options: ['off', 'r_p_m_400', 'r_p_m_600', 'r_p_m_700', 'r_p_m_800', 'r_p_m_900', 'r_p_m_1000', 'r_p_m_1200', 'r_p_m_1400', 'r_p_m_1600', 'ul_off', 'ul_low'].map((x) => SPIN + x) });
  add('wm', 'select.waschmaschine_vario_perfect', 'vario_perfect', w(`${VP}eco_perfect`), { options: ['off', 'eco_perfect', 'speed_perfect'].map((x) => VP + x) });
  add('wm', 'sensor.waschmaschine_niedriger_fullstand_von_i_dos_1', 'poor_i_dos_1_fill_level', w('off'));
  add('wm', 'sensor.waschmaschine_niedriger_fullstand_von_i_dos_2', 'poor_i_dos_2_fill_level', w('present'));
  add('wm', 'number.waschmaschine_i_dos_1_basisstufe', 'washer_i_dos_1_base_level', w(55), { unit_of_measurement: 'mL' });
  add('wm', 'number.waschmaschine_i_dos_2_basisstufe', 'washer_i_dos_2_base_level', w(30), { unit_of_measurement: 'mL' });
  add('wm', 'binary_sensor.waschmaschine_fernstart', 'remote_start', w('on'));
  add('wm', 'button.waschmaschine_programm_fortsetzen', 'resume_program', w('unknown'));
  add('wm', 'button.waschmaschine_programm_stoppen', 'stop_program', w('unknown'));

  add('wm', 'binary_sensor.waschmaschine_konnektivitat', undefined, name === 'stumm' ? 'unavailable' : off ? 'off' : 'on', { device_class: 'connectivity' });

  add('tr', 'switch.trockner_power', 'power', 'on', {}, -40);
  add('tr', 'sensor.trockner_betriebszustand', 'operation_state', run ? 'run' : 'ready', {}, -31);
  add('tr', 'sensor.trockner_tur', 'door', run ? 'closed' : 'open');
  add('tr', 'sensor.trockner_programm_fortschritt', 'program_progress', run ? 24 : 'unavailable');
  add('tr', 'sensor.trockner_programm_endzeit', 'program_finish_time', run ? at(98) : 'unavailable');
  add('tr', 'select.trockner_aktives_programm', 'active_program', run ? DP[8] : 'unknown', { options: DP });
  add('tr', 'select.trockner_ausgewahltes_programm', 'selected_program', run ? DP[8] : DP[0], { options: DP });
  add('tr', 'select.trockner_trocknungsziel', 'drying_target', `${DT}cupboard_dry`, { options: ['iron_dry', 'cupboard_dry', 'cupboard_dry_plus'].map((x) => DT + x) });
  add('tr', 'binary_sensor.trockner_fernstart', 'remote_start', run ? 'on' : 'off');
  add('tr', 'button.trockner_programm_fortsetzen', 'resume_program', 'unavailable');
  add('tr', 'button.trockner_programm_stoppen', 'stop_program', 'unknown');

  // Ein anderes Home-Connect-Gerät darf nicht verwechselt werden.
  add('gs', 'sensor.geschirrspuler_betriebszustand', 'operation_state', 'run');
  const plain = (id, state, attributes = {}) => { states[id] = { entity_id: id, state, attributes, last_changed: at(-30) }; };
  plain('switch.kind_1', 'on');
  plain('switch.kind_2', 'off');
  plain('light.flur', 'off');
  plain('light.eltern', 'off');
  plain('light.bad', 'on');
  plain('cover.kind_1', 'open', { current_position: 40 });
  plain('cover.kind_2', 'closed', { current_position: 0 });
  plain('cover.eltern_1', 'open', { current_position: 100 });
  plain('cover.eltern_2', 'open', { current_position: 100 });
  plain('cover.bad', 'closed', { current_position: 0 });
  return { states, entities, devices: { wm: { id: 'wm', name: 'Waschmaschine' }, tr: { id: 'tr', name: 'Trockner' }, gs: { id: 'gs', name: 'Geschirrspüler' } } };
}
