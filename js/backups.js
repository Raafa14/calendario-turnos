// Copias automáticas en este dispositivo: se guardan antes de cualquier paso de
// sincronización que pueda quitar datos, para poder recuperarlos desde Ajustes.
import { same } from './syncdiff.js';

export const AUTO_BACKUPS_KEY = 'shifterpro_auto_backups';
export const MAX_AUTO_BACKUPS = 8;

function countDays(data) {
    return Object.keys((data && data.daysData) || {}).length;
}

function countNotes(data) {
    return Object.values((data && data.daysData) || {})
        .filter(d => d && ((d.customText || '').trim() || (d.secondaryText || '').trim())).length;
}

export function listAutoBackups(storage = globalThis.localStorage) {
    try {
        const list = JSON.parse(storage.getItem(AUTO_BACKUPS_KEY) || '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

// Guarda una copia (la más reciente primero). No duplica si ya hay una idéntica.
export function saveAutoBackup(reason, data, storage = globalThis.localStorage) {
    if (!data || countDays(data) === 0 && !(data.notes || []).length && !(data.tasks || []).length) return false;
    let list = listAutoBackups(storage);
    if (list.some(b => same(b.data, data))) return false;
    list.unshift({ at: Date.now(), reason, days: countDays(data), dayNotes: countNotes(data), data });
    list = list.slice(0, MAX_AUTO_BACKUPS);
    while (list.length) {
        try {
            storage.setItem(AUTO_BACKUPS_KEY, JSON.stringify(list));
            return true;
        } catch {
            list.pop(); // sin espacio: se descarta la copia más antigua
        }
    }
    return false;
}
