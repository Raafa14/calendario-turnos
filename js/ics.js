// Exportación de turnos a formato iCalendar (.ics) compatible con Google, Apple y Outlook.

function escapeIcsText(text) {
    return String(text || '')
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
}

function pad(n) { return String(n).padStart(2, '0'); }

function toLocalStamp(date) {
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
}

function toUtcStamp(date) {
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function parseTime(str, fallback) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(str || '');
    return m ? [Number(m[1]), Number(m[2])] : fallback;
}

export function buildIcs(daysData, shifts, now = new Date()) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ShifterPro//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:ShifterPro'];
    const dtStamp = toUtcStamp(now);

    Object.keys(daysData || {}).sort().forEach(key => {
        const d = daysData[key];
        if (!d) return;
        const shift = shifts?.[d.shiftId];
        const hasShift = shift && shift.id !== 'NONE';
        if (!hasShift && !d.customText) return;

        const [y, mo, da] = key.split('-').map(Number);
        const summaryParts = [];
        if (hasShift) summaryParts.push(shift.name);
        if (d.customText) summaryParts.push(d.customText);

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${key}-${d.shiftId || 'nota'}@shifterpro`);
        lines.push(`DTSTAMP:${dtStamp}`);
        lines.push(`SUMMARY:${escapeIcsText(summaryParts.join(' · '))}`);

        const hours = (Number(d.hours) || 0) + (Number(d.extraHours) || 0);
        if (hasShift && hours > 0) {
            const [h, m] = parseTime(d.startTime || shift.startTime, [8, 0]);
            const start = new Date(y, mo - 1, da, h, m);
            const end = new Date(start.getTime() + hours * 3600 * 1000);
            lines.push(`DTSTART:${toLocalStamp(start)}`);
            lines.push(`DTEND:${toLocalStamp(end)}`);
        } else {
            const next = new Date(y, mo - 1, da + 1);
            lines.push(`DTSTART;VALUE=DATE:${key.replace(/-/g, '')}`);
            lines.push(`DTEND;VALUE=DATE:${next.getFullYear()}${pad(next.getMonth() + 1)}${pad(next.getDate())}`);
            lines.push('TRANSP:TRANSPARENT');
        }

        if (d.alarmEnabled && d.alarmTime && hasShift && hours > 0) {
            const [sh, sm] = parseTime(d.startTime || shift.startTime, [8, 0]);
            const [ah, am] = parseTime(d.alarmTime, [sh, sm]);
            let minutesBefore = (sh * 60 + sm) - (ah * 60 + am);
            if (minutesBefore < 0) minutesBefore += 24 * 60;
            lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeIcsText(summaryParts.join(' · '))}`, `TRIGGER:-PT${minutesBefore}M`, 'END:VALARM');
        }
        lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
}
