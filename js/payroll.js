// Cálculos puros de nómina y festivos (sin acceso al DOM) para poder probarlos.

function easterSunday(year) {
    // Algoritmo de Meeus/Jones/Butcher (calendario gregoriano)
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
}

function keyOf(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const NATIONAL_FIXED = [
    ['01-01', 'Año Nuevo'],
    ['01-06', 'Reyes'],
    ['05-01', 'Día del Trabajo'],
    ['08-15', 'Asunción'],
    ['10-12', 'Fiesta Nacional'],
    ['11-01', 'Todos los Santos'],
    ['12-06', 'Constitución'],
    ['12-08', 'Inmaculada'],
    ['12-25', 'Navidad']
];

const nationalCache = new Map();

// Festivos nacionales de España para un año: { 'YYYY-MM-DD': 'Nombre' }
export function getNationalHolidays(year) {
    if (nationalCache.has(year)) return nationalCache.get(year);
    const map = {};
    NATIONAL_FIXED.forEach(([md, name]) => { map[`${year}-${md}`] = name; });
    const goodFriday = easterSunday(year);
    goodFriday.setDate(goodFriday.getDate() - 2);
    map[keyOf(goodFriday)] = 'Viernes Santo';
    nationalCache.set(year, map);
    return map;
}

// Devuelve el nombre del festivo o '' si no lo es.
// customHolidays: { 'YYYY-MM-DD': 'Nombre' } añadidos por el usuario (locales/autonómicos)
export function getHolidayName(dateKey, { showNational = true, customHolidays = {} } = {}) {
    if (customHolidays && customHolidays[dateKey]) return customHolidays[dateKey];
    if (!showNational) return '';
    const year = Number(dateKey.slice(0, 4));
    return getNationalHolidays(year)[dateKey] || '';
}

// Tarifa normal aplicable a un día: la tarifa propia del turno manda si existe.
export function resolveDayRate(day, shifts, baseRate) {
    const shift = shifts ? shifts[day.shiftId] : null;
    const custom = shift ? Number(shift.customRate) : 0;
    return custom > 0 ? custom : (Number(baseRate) || 0);
}

export function computeDayPay(day, shifts, baseRate, extraRate) {
    const h = Number(day.hours) || 0;
    const ex = Number(day.extraHours) || 0;
    const plus = Number(day.shiftPlus) || 0;
    const rate = resolveDayRate(day, shifts, baseRate);
    return { hours: h, extraHours: ex, plus, rate, pay: (h * rate) + (ex * (Number(extraRate) || 0)) + plus };
}

export function isWorkedDay(day) {
    return (Number(day.hours) || 0) > 0 || (Number(day.extraHours) || 0) > 0 ||
        (Number(day.shiftPlus) || 0) > 0 || (Number(day.tips) || 0) > 0;
}

/**
 * Resumen de nómina de un mes.
 * opts: { baseRate, extraRate, retentionPercent, holidayPlus, holidayOpts }
 */
export function computeMonthPayroll(daysData, shifts, year, month, opts = {}) {
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const baseRate = Number(opts.baseRate) || 0;
    const extraRate = Number(opts.extraRate) || 0;
    const holidayPlus = Number(opts.holidayPlus) || 0;

    let daysWorked = 0, normalHours = 0, extraHours = 0, grossMoney = 0, totalPlus = 0, totalTips = 0;
    let holidaysWorked = 0, holidayMoney = 0;

    Object.keys(daysData || {}).filter(k => k.startsWith(prefix)).sort().forEach(key => {
        const d = daysData[key];
        if (!d || !isWorkedDay(d)) return;
        const { hours, extraHours: ex, plus, pay } = computeDayPay(d, shifts, baseRate, extraRate);
        daysWorked++;
        normalHours += hours;
        extraHours += ex;
        grossMoney += pay;
        totalPlus += plus;
        totalTips += Number(d.tips) || 0;
        if (holidayPlus > 0 && (hours > 0 || ex > 0) && getHolidayName(key, opts.holidayOpts)) {
            holidaysWorked++;
            holidayMoney += holidayPlus;
        }
    });

    grossMoney += holidayMoney;
    totalPlus += holidayMoney;
    const retention = (Number(opts.retentionPercent) || 0) / 100;
    const netMoney = grossMoney * (1 - retention);
    return {
        daysWorked, normalHours, extraHours, grossMoney, totalPlus, netMoney, totalTips,
        holidaysWorked, holidayMoney, realTotal: netMoney + totalTips
    };
}

// Resumen anual: 12 meses + totales + vacaciones usadas
export function computeYearSummary(daysData, shifts, year, opts = {}) {
    const months = [];
    const totals = { daysWorked: 0, normalHours: 0, extraHours: 0, grossMoney: 0, netMoney: 0, totalTips: 0, realTotal: 0, holidaysWorked: 0 };
    for (let m = 0; m < 12; m++) {
        const s = computeMonthPayroll(daysData, shifts, year, m, opts);
        months.push(s);
        Object.keys(totals).forEach(k => { totals[k] += s[k]; });
    }
    const vacationUsed = Object.keys(daysData || {})
        .filter(k => k.startsWith(`${year}-`) && daysData[k]?.shiftId === 'V').length;
    return { months, totals, vacationUsed };
}
