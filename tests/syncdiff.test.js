import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDiff, applyDiff, buildFirestoreUpdate, isEmptyDiff, same } from '../js/syncdiff.js';

test('detecta cambios por día y por campo', () => {
    const base = { hourlyRate: 10, daysData: { '2026-01-01': { shiftId: 'M' }, '2026-01-02': { shiftId: 'N' } } };
    const cur = { hourlyRate: 12, daysData: { '2026-01-01': { shiftId: 'M' }, '2026-01-03': { shiftId: 'L' } } };
    const d = computeDiff(base, cur);
    assert.deepEqual(d.fields, { hourlyRate: 12 });
    assert.deepEqual(d.daysSet, { '2026-01-03': { shiftId: 'L' } });
    assert.deepEqual(d.daysDel, ['2026-01-02']);
    assert.ok(!isEmptyDiff(d));
});

test('sin cambios = diff vacío aunque cambie el orden de claves', () => {
    const a = { profile: { name: 'A', role: 'B' }, daysData: {} };
    const b = { daysData: {}, profile: { role: 'B', name: 'A' } };
    assert.ok(isEmptyDiff(computeDiff(a, b)));
    assert.ok(same(a, b));
});

test('ediciones en dos dispositivos sobre días distintos no se pisan', () => {
    const base = { daysData: { '2026-01-01': { shiftId: 'M' } } };
    // Dispositivo A cambia el día 2; mientras, llega de la nube el día 5 editado en B
    const localA = { daysData: { '2026-01-01': { shiftId: 'M' }, '2026-01-02': { shiftId: 'N' } } };
    const remote = { daysData: { '2026-01-01': { shiftId: 'M' }, '2026-01-05': { shiftId: 'V' } } };
    const merged = applyDiff(remote, computeDiff(base, localA));
    assert.deepEqual(Object.keys(merged.daysData).sort(), ['2026-01-01', '2026-01-02', '2026-01-05']);
});

test('construye actualización de Firestore por rutas de día', () => {
    const DEL = Symbol('delete');
    const u = buildFirestoreUpdate({ fields: { theme: 'light' }, daysSet: { '2026-02-01': { shiftId: 'M' } }, daysDel: ['2026-02-02'] }, DEL);
    assert.equal(u.theme, 'light');
    assert.deepEqual(u['daysData.2026-02-01'], { shiftId: 'M' });
    assert.equal(u['daysData.2026-02-02'], DEL);
});
