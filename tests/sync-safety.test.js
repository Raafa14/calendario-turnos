import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeUnion, lostCalendarContent, computeDiff, applyDiff } from '../js/syncdiff.js';
import { applyShiftToDay } from '../js/dayops.js';
import { saveAutoBackup, listAutoBackups, MAX_AUTO_BACKUPS } from '../js/backups.js';

function memoryStorage() {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

test('unir nube y dispositivo no borra días de ninguno de los dos', () => {
    const remote = { hourlyRate: 12, daysData: { '2026-12-01': { customText: 'nube' }, '2026-12-03': { customText: 'solo nube' } } };
    const local = { hourlyRate: 10, daysData: { '2026-12-01': { customText: 'móvil' }, '2026-12-02': { customText: 'solo móvil' } } };
    const m = mergeUnion(remote, local);
    assert.deepEqual(Object.keys(m.daysData).sort(), ['2026-12-01', '2026-12-02', '2026-12-03']);
    assert.equal(m.daysData['2026-12-01'].customText, 'nube');
    assert.equal(m.hourlyRate, 12);
});

test('unir conserva notas y tareas de ambos por id', () => {
    const m = mergeUnion({ notes: [{ id: 'a' }], tasks: [] }, { notes: [{ id: 'a' }, { id: 'b' }], tasks: [{ id: 't' }] });
    assert.deepEqual(m.notes.map(n => n.id), ['a', 'b']);
    assert.deepEqual(m.tasks.map(n => n.id), ['t']);
});

test('dispositivo antiguo sin referencia ya no borra días de la nube (antes sí)', () => {
    const remote = { daysData: { '2026-12-01': { customText: 'x' }, '2026-12-10': { customText: 'nueva en otro móvil' } } };
    const staleLocal = { daysData: { '2026-12-01': { customText: 'x' } } };
    // Comportamiento antiguo: base = remote → se calculaba un borrado del día 10
    assert.deepEqual(computeDiff(remote, staleLocal).daysDel, ['2026-12-10']);
    // Ahora se une
    assert.ok('2026-12-10' in mergeUnion(remote, staleLocal).daysData);
    assert.ok('2026-12-10' in applyDiff(remote, computeDiff(staleLocal, staleLocal)).daysData);
});

test('detecta cuando se van a perder notas del calendario', () => {
    const before = { daysData: { a: { customText: 'hola' }, b: { shiftId: 'M' } } };
    assert.deepEqual(lostCalendarContent(before, { daysData: { b: { shiftId: 'M' } } }), ['a']);
    assert.deepEqual(lostCalendarContent(before, { daysData: { a: { customText: 'hola', shiftId: 'N' }, b: {} } }), []);
});

test('aplicar turno "Ninguno" no borra la nota del día', () => {
    const day = { shiftId: 'M', hours: 8, customText: 'Dentista', hasSecondary: true, secondaryText: 'Examen' };
    const r = applyShiftToDay(day, { id: 'NONE' }, { hourlyRate: 10, extraRate: 12 });
    assert.equal(r.customText, 'Dentista');
    assert.equal(r.secondaryText, 'Examen');
    assert.equal(r.shiftId, 'NONE');
    assert.equal(applyShiftToDay({ shiftId: 'M', hours: 8 }, { id: 'NONE' }, {}), null);
});

test('aplicar un turno conserva la 2ª actividad', () => {
    const r = applyShiftToDay({ customText: 'n', hasSecondary: true, secondaryText: 'Gym', secondarySticker: '🏋️' },
        { id: 'N', defaultHours: 8 }, { hourlyRate: 10, extraRate: 12 });
    assert.equal(r.shiftId, 'N');
    assert.equal(r.secondaryText, 'Gym');
    assert.equal(r.secondarySticker, '🏋️');
    assert.equal(r.hours, 8);
});

test('copias automáticas: sin duplicados y con límite', () => {
    const s = memoryStorage();
    assert.ok(saveAutoBackup('x', { daysData: { a: { customText: '1' } } }, s));
    assert.ok(!saveAutoBackup('x', { daysData: { a: { customText: '1' } } }, s));
    for (let i = 0; i < MAX_AUTO_BACKUPS + 3; i++) saveAutoBackup('x', { daysData: { [`d${i}`]: {} } }, s);
    const list = listAutoBackups(s);
    assert.equal(list.length, MAX_AUTO_BACKUPS);
    assert.equal(list[0].days, 1);
});
