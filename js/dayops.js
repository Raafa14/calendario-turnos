// Operaciones sobre un día del calendario que no deben perder lo que el usuario escribió.

// ¿Tiene el día algo personal aparte del turno? (notas, stickers, 2ª actividad, gimnasio...)
export function dayHasPersonalContent(d) {
    if (!d) return false;
    return Boolean(
        (d.customText && String(d.customText).trim()) ||
        d.sticker ||
        d.hasSecondary ||
        (d.secondaryText && String(d.secondaryText).trim()) ||
        d.secondarySticker ||
        d.workoutGroup ||
        d.creatineTaken ||
        (Number(d.tips) || 0) > 0
    );
}

// Aplica un turno a un día conservando notas, stickers y 2ª actividad.
// Devuelve el nuevo objeto del día, o null si el día queda vacío y se puede borrar.
export function applyShiftToDay(existing, shift, rates) {
    existing = existing || {};
    if (!shift || shift.id === 'NONE') {
        if (!dayHasPersonalContent(existing)) return null;
        return {
            ...existing,
            shiftId: 'NONE',
            hours: 0,
            extraHours: 0,
            shiftPlus: 0,
            alarmEnabled: false
        };
    }
    return {
        ...existing,
        shiftId: shift.id,
        useCustomColor: existing.hasSecondary ? Boolean(existing.useCustomColor) : false,
        customBgColor: existing.customBgColor || '#ffe082',
        workoutGroup: existing.workoutGroup || '',
        creatineTaken: existing.creatineTaken || false,
        hours: Number(shift.defaultHours) || 0,
        extraHours: 0,
        hourlyRate: (Number(shift.customRate) > 0) ? Number(shift.customRate) : rates.hourlyRate,
        extraRate: rates.extraRate,
        shiftPlus: Number(shift.shiftPlus) || 0,
        tips: existing.tips || 0,
        alarmEnabled: false,
        startTime: shift.startTime || '08:00',
        alarmTime: shift.alarmTime || '06:00',
        customText: existing.customText || '',
        fontSize: existing.fontSize || 13,
        prioritizeText: existing.prioritizeText ?? true,
        sticker: existing.sticker || ''
    };
}
