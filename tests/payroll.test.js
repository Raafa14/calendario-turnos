import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMonthPayroll, computeYearSummary, getHolidayName, getNationalHolidays, resolveDayRate } from '../js/payroll.js';

const shifts = {
    NONE: { id: 'NONE', name: 'Ninguno', customRate: 0 },
    M: { id: 'M', name: 'Mañana', customRate: 0 },
    N: { id: 'N', name: 'Noche', customRate: 14 },
    V: { id: 'V', name: 'Vacaciones', customRate: 0 }
};

test('usa la tarifa propia del turno cuando existe', () => {
    assert.equal(resolveDayRate({ shiftId: 'N' }, shifts, 10), 14);
    assert.equal(resolveDayRate({ shiftId: 'M' }, shifts, 10), 10);
    assert.equal(resolveDayRate({ shiftId: 'X' }, shifts, 10), 10);
});

test('resumen mensual con tarifa base, nocturna, extras, plus, bote y retención', () => {
    const days = {
        '2026-03-02': { shiftId: 'M', hours: 8, extraHours: 2 },
        '2026-03-03': { shiftId: 'N', hours: 8, shiftPlus: 5, tips: 12 },
        '2026-03-04': { shiftId: 'NONE', hours: 0 },
        '2026-04-01': { shiftId: 'M', hours: 8 }
    };
    const s = computeMonthPayroll(days, shifts, 2026, 2, { baseRate: 10, extraRate: 15, retentionPercent: 10 });
    assert.equal(s.daysWorked, 2);
    assert.equal(s.normalHours, 16);
    assert.equal(s.extraHours, 2);
    // 8*10 + 2*15 + 8*14 + 5 = 227
    assert.equal(s.grossMoney, 227);
    assert.equal(s.totalTips, 12);
    assert.ok(Math.abs(s.netMoney - 204.3) < 1e-9);
    assert.ok(Math.abs(s.realTotal - 216.3) < 1e-9);
});

test('festivos nacionales incluyen Viernes Santo calculado', () => {
    const h2026 = getNationalHolidays(2026);
    assert.equal(h2026['2026-04-03'], 'Viernes Santo');
    assert.equal(h2026['2026-12-25'], 'Navidad');
    assert.equal(getNationalHolidays(2027)['2027-03-26'], 'Viernes Santo');
    assert.equal(getHolidayName('2026-12-08'), 'Inmaculada');
    assert.equal(getHolidayName('2026-12-08', { showNational: false }), '');
    assert.equal(getHolidayName('2026-06-24', { customHolidays: { '2026-06-24': 'San Juan' } }), 'San Juan');
});

test('plus de festivo solo en festivos trabajados', () => {
    const days = {
        '2026-12-25': { shiftId: 'M', hours: 8 },
        '2026-12-08': { shiftId: 'V', hours: 0 },
        '2026-12-09': { shiftId: 'M', hours: 8 }
    };
    const s = computeMonthPayroll(days, shifts, 2026, 11, { baseRate: 10, holidayPlus: 20 });
    assert.equal(s.holidaysWorked, 1);
    assert.equal(s.grossMoney, 180);
});

test('resumen anual suma meses y cuenta vacaciones', () => {
    const days = {
        '2026-01-05': { shiftId: 'M', hours: 8 },
        '2026-07-10': { shiftId: 'V' },
        '2026-07-11': { shiftId: 'V' },
        '2025-07-11': { shiftId: 'V' }
    };
    const y = computeYearSummary(days, shifts, 2026, { baseRate: 10 });
    assert.equal(y.months.length, 12);
    assert.equal(y.totals.daysWorked, 1);
    assert.equal(y.totals.realTotal, 80);
    assert.equal(y.vacationUsed, 2);
});
