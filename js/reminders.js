// Recordatorio del turno de mañana mediante notificaciones del navegador.
// Nota: una web no puede programar avisos con la app totalmente cerrada; el aviso
// se lanza mientras la app esté abierta o en segundo plano, o al abrirla después de la hora.
import { state, formatDateKey } from './state.js';

const LAST_NOTIFIED_KEY = 'shifterpro_last_reminder';
let timer = null;

export function remindersSupported() {
    return 'Notification' in window && 'serviceWorker' in navigator;
}

export async function requestReminderPermission() {
    if (!remindersSupported()) return 'unsupported';
    if (Notification.permission === 'granted' || Notification.permission === 'denied') return Notification.permission;
    return Notification.requestPermission();
}

function tomorrowInfo(now = new Date()) {
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const key = formatDateKey(tmr.getFullYear(), tmr.getMonth(), tmr.getDate());
    const info = state.daysData[key];
    const shift = info ? state.shifts[info.shiftId] : null;
    if (!info || !shift || shift.id === 'NONE' || !(Number(info.hours) > 0 || Number(info.extraHours) > 0)) return null;
    return { key, info, shift };
}

async function showReminder(data) {
    const { info, shift } = data;
    const start = info.startTime || shift.startTime || '';
    const alarm = info.alarmEnabled && info.alarmTime ? ` · Alarma ${info.alarmTime}` : '';
    const body = `${shift.name}${start ? ` · Entrada ${start}` : ''}${alarm}${info.customText ? `\n${info.customText}` : ''}`;
    const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: `turno-${data.key}` };
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.showNotification('Mañana trabajas', opts);
        else new Notification('Mañana trabajas', opts);
    } catch (e) {
        console.warn('No se pudo mostrar el recordatorio:', e);
    }
}

export function checkReminder(now = new Date()) {
    if (!state.reminders?.enabled || !remindersSupported() || Notification.permission !== 'granted') return;
    const [h, m] = (state.reminders.time || '21:00').split(':').map(Number);
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    if (now < due) return;
    const data = tomorrowInfo(now);
    if (!data) return;
    let last = null;
    try { last = localStorage.getItem(LAST_NOTIFIED_KEY); } catch (e) { /* ignorar */ }
    if (last === data.key) return;
    try { localStorage.setItem(LAST_NOTIFIED_KEY, data.key); } catch (e) { /* ignorar */ }
    showReminder(data);
}

export function startReminderLoop() {
    if (timer) clearInterval(timer);
    checkReminder();
    timer = setInterval(checkReminder, 60 * 1000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkReminder();
    });
}
