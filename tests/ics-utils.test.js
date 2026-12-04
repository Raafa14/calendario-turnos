import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs } from '../js/ics.js';
import { escapeHtml, hashPin, verifyPin } from '../js/utils.js';

const shifts = { NONE: { id: 'NONE', name: 'Ninguno' }, M: { id: 'M', name: 'Mañana', startTime: '08:00' } };

test('ICS válido con UID, DTSTAMP, fin y alarma', () => {
    const ics = buildIcs({
        '2026-05-04': { shiftId: 'M', hours: 8, startTime: '07:00', alarmEnabled: true, alarmTime: '06:00', customText: 'Planta 2, sala A' },
        '2026-05-05': { shiftId: 'NONE', customText: 'Médico' }
    }, shifts, new Date(Date.UTC(2026, 0, 1)));
    assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /UID:2026-05-04-M@shifterpro/);
    assert.match(ics, /DTSTAMP:20260101T000000Z/);
    assert.match(ics, /DTSTART:20260504T070000\r\nDTEND:20260504T150000/);
    assert.match(ics, /TRIGGER:-PT60M/);
    assert.match(ics, /SUMMARY:Mañana · Planta 2\\, sala A/);
    assert.match(ics, /DTSTART;VALUE=DATE:20260505\r\nDTEND;VALUE=DATE:20260506/);
    assert.match(ics, /END:VCALENDAR\r\n$/);
});

test('escapeHtml neutraliza etiquetas', () => {
    assert.equal(escapeHtml('<img src=x onerror="a()">'), '&lt;img src=x onerror=&quot;a()&quot;&gt;');
    assert.equal(escapeHtml(null), '');
});

test('PIN con hash y compatibilidad con PIN antiguo', async () => {
    const h = await hashPin('1234');
    assert.match(h, /^sha256:[0-9a-f]{64}$/);
    assert.ok(await verifyPin('1234', h));
    assert.ok(!(await verifyPin('0000', h)));
    assert.ok(await verifyPin('1234', '1234'));
});
