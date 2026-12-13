import {
    state,
    APP_VERSION,
    STORAGE_KEY,
    loadState,
    saveState,
    applyParsedState,
    getSerializableState,
    applyTheme,
    registerRenderAllHook,
    registerSwitchTabHook
} from './state.js';
import { showToast, confirmDialog, promptDialog, hashPin, verifyPin, escapeHtml } from './utils.js';

import { initCloudSync, bindCloudEvents, updateProfileUI } from './cloud.js';
import { buildIcs } from './ics.js';
import { listAutoBackups, saveAutoBackup } from './backups.js';
import { bindYearSummaryEvents } from './yearly.js';
import { remindersSupported, requestReminderPermission, startReminderLoop, checkReminder } from './reminders.js';
import {
    renderCalendar,
    renderTomorrowBanner,
    initStickerSelector,
    initDayQuickPalette,
    changeMonth,
    toggleBatchMode,
    bindCalendarEvents
} from './calendar.js';

import {
    renderStats,
    renderWallet,
    renderPiggyBank,
    renderFixedExpenses,
    renderDebts,
    updatePinUI,
    bindFinanceEvents
} from './finance.js';

import { renderGymView, bindGymEvents } from './gym.js';
import { renderCycleView, bindCycleEvents } from './cycle.js';
import { renderTasksView, bindTaskEvents } from './tasks.js';
import {
    initPatternDefaultDate,
    initColorPalette,
    renderShiftsConfigList,
    renderPatternGenerator,
    bindShiftEvents
} from './shifts.js';

export function applyModuleVisibility() {
    const isCycle = state.cycle?.enabled !== false;
    const isGym = state.gymEnabled !== false;

    // 1. Barra de navegación inferior
    const cycleTab = document.querySelector('.bottom-nav__item[data-tab="cycleView"]');
    if (cycleTab) cycleTab.style.display = isCycle ? '' : 'none';

    const gymTab = document.querySelector('.bottom-nav__item[data-tab="gymView"]');
    if (gymTab) gymTab.style.display = isGym ? '' : 'none';

    // 2. Si la vista activa es de un módulo desactivado, volver a Calendario
    const activeView = document.querySelector('.view.view--active');
    if (activeView) {
        if (!isCycle && activeView.id === 'cycleView') switchTab('calendarView');
        if (!isGym && activeView.id === 'gymView') switchTab('calendarView');
    }

    // 3. Resumen y filtros del calendario
    const calSumGymPill = document.getElementById('calSumGymPill');
    if (calSumGymPill) calSumGymPill.style.display = isGym ? '' : 'none';

    const gymFilterBtn = document.querySelector('.task-pill-btn[data-cal-filter="GYM"]');
    if (gymFilterBtn) gymFilterBtn.style.display = isGym ? '' : 'none';

    const dayGymSection = document.getElementById('dayGymSection');
    if (dayGymSection) dayGymSection.style.display = isGym ? '' : 'none';

    const dayPeriodRow = document.getElementById('dayPeriodRow');
    if (dayPeriodRow) dayPeriodRow.style.display = isCycle ? '' : 'none';

    if (!isGym && state.calendarFilter === 'GYM') {
        state.calendarFilter = 'ALL';
        document.querySelectorAll('#calendarFilterPills .task-pill-btn').forEach(b => {
            b.classList.toggle('task-pill-btn--active', b.dataset.calFilter === 'ALL');
        });
    }
}

function initSettingsModal() {
    const btnOpen = document.getElementById('btnOpenSettings');
    const btnOpenFromProfile = document.getElementById('btnOpenSettingsFromProfile');
    const modal = document.getElementById('settingsModal');
    const btnClose = document.getElementById('btnCloseSettingsModal');
    const btnSave = document.getElementById('btnSaveSettingsModal');
    const toggleCycle = document.getElementById('settingToggleCycle');
    const toggleGym = document.getElementById('settingToggleGym');

    const toggleHolidays = document.getElementById('settingToggleHolidays');
    const holidayPlusInput = document.getElementById('settingHolidayPlus');
    const toggleReminders = document.getElementById('settingToggleReminders');
    const reminderTimeInput = document.getElementById('settingReminderTime');
    const reminderNote = document.getElementById('reminderSupportNote');

    function renderCustomHolidays() {
        const list = document.getElementById('customHolidayList');
        if (!list) return;
        const entries = Object.entries(state.customHolidays || {}).sort(([a], [b]) => a.localeCompare(b));
        list.innerHTML = entries.length
            ? entries.map(([date, name]) => {
                const [y, m, d] = date.split('-');
                return `<li><span><strong>${d}/${m}/${y}</strong> · ${escapeHtml(name)}</span><button type="button" data-date="${escapeHtml(date)}" aria-label="Quitar festivo ${escapeHtml(name)}">&times;</button></li>`;
            }).join('')
            : '<li><span>No has añadido festivos locales.</span></li>';
    }

    function updateReminderNote() {
        if (!reminderNote) return;
        if (!remindersSupported()) {
            reminderNote.textContent = 'Tu navegador no admite notificaciones. En iPhone, instala la app en la pantalla de inicio (Compartir → Añadir a inicio) para poder usarlas.';
        } else if (Notification.permission === 'denied') {
            reminderNote.textContent = 'Las notificaciones están bloqueadas para ShifterPro. Actívalas en los ajustes del navegador.';
        } else {
            reminderNote.textContent = 'El aviso llega mientras la app esté abierta o en segundo plano, o al abrirla después de esa hora.';
        }
    }

    function syncCheckboxes() {
        if (toggleCycle) toggleCycle.checked = state.cycle?.enabled !== false;
        if (toggleGym) toggleGym.checked = state.gymEnabled !== false;
        if (toggleHolidays) toggleHolidays.checked = state.showNationalHolidays !== false;
        if (holidayPlusInput) holidayPlusInput.value = state.holidayPlus || '';
        if (toggleReminders) toggleReminders.checked = Boolean(state.reminders?.enabled);
        if (reminderTimeInput) reminderTimeInput.value = state.reminders?.time || '21:00';
        renderCustomHolidays();
        updateReminderNote();
    }

    if (toggleHolidays) toggleHolidays.addEventListener('change', () => {
        state.showNationalHolidays = toggleHolidays.checked;
        saveState();
        renderAll();
    });

    if (holidayPlusInput) holidayPlusInput.addEventListener('input', () => {
        state.holidayPlus = Math.max(0, parseFloat(holidayPlusInput.value) || 0);
        saveState();
        renderAll();
    });

    const btnAddHoliday = document.getElementById('btnAddCustomHoliday');
    if (btnAddHoliday) btnAddHoliday.addEventListener('click', () => {
        const dateEl = document.getElementById('customHolidayDate');
        const nameEl = document.getElementById('customHolidayName');
        const date = dateEl.value;
        const name = nameEl.value.trim() || 'Festivo local';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return showToast('Elige la fecha del festivo.', 'error');
        state.customHolidays = { ...(state.customHolidays || {}), [date]: name };
        dateEl.value = '';
        nameEl.value = '';
        saveState();
        renderCustomHolidays();
        renderAll();
        showToast('Festivo añadido.', 'success');
    });

    const holidayList = document.getElementById('customHolidayList');
    if (holidayList) holidayList.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-date]');
        if (!btn) return;
        const next = { ...(state.customHolidays || {}) };
        delete next[btn.dataset.date];
        state.customHolidays = next;
        saveState();
        renderCustomHolidays();
        renderAll();
    });

    if (toggleReminders) toggleReminders.addEventListener('change', async () => {
        if (toggleReminders.checked) {
            const perm = await requestReminderPermission();
            if (perm !== 'granted') {
                toggleReminders.checked = false;
                updateReminderNote();
                return showToast(perm === 'unsupported' ? 'Este navegador no admite notificaciones.' : 'Necesitas permitir las notificaciones para activar el aviso.', 'error');
            }
        }
        state.reminders = { ...(state.reminders || {}), enabled: toggleReminders.checked, time: reminderTimeInput?.value || '21:00' };
        saveState();
        updateReminderNote();
        if (state.reminders.enabled) {
            showToast(`Te avisaremos a las ${state.reminders.time} del turno del día siguiente.`, 'success');
            checkReminder();
        }
    });

    if (reminderTimeInput) reminderTimeInput.addEventListener('change', () => {
        state.reminders = { ...(state.reminders || {}), time: reminderTimeInput.value || '21:00' };
        saveState();
    });

    function openModal() {
        syncCheckboxes();
        if (modal) modal.classList.add('modal--open');
    }

    function closeModal() {
        if (modal) modal.classList.remove('modal--open');
    }

    if (btnOpen) btnOpen.addEventListener('click', openModal);
    if (btnOpenFromProfile) btnOpenFromProfile.addEventListener('click', openModal);
    if (btnClose) btnClose.addEventListener('click', closeModal);

    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    function saveAndApplySettings() {
        if (toggleCycle) {
            if (!state.cycle) state.cycle = {};
            state.cycle.enabled = toggleCycle.checked;
        }
        if (toggleGym) {
            state.gymEnabled = toggleGym.checked;
        }
        saveState();
        applyModuleVisibility();
        renderAll();
    }

    if (toggleCycle) toggleCycle.addEventListener('change', saveAndApplySettings);
    if (toggleGym) toggleGym.addEventListener('change', saveAndApplySettings);

    if (btnSave) {
        btnSave.addEventListener('click', () => {
            saveAndApplySettings();
            closeModal();
        });
    }
}

function initLegalModal() {
    const legalModal = document.getElementById('legalModal');
    const btnOpen = document.getElementById('btnOpenLegalModal');
    const btnClose = document.getElementById('btnCloseLegalModal');
    const btnConfirm = document.getElementById('btnConfirmCloseLegal');

    if (btnOpen && legalModal) {
        btnOpen.addEventListener('click', () => {
            legalModal.classList.add('modal--open');
        });
    }

    if (btnClose && legalModal) {
        btnClose.addEventListener('click', () => {
            legalModal.classList.remove('modal--open');
        });
    }

    if (btnConfirm && legalModal) {
        btnConfirm.addEventListener('click', () => {
            legalModal.classList.remove('modal--open');
        });
    }

    if (legalModal) {
        legalModal.addEventListener('click', (e) => {
            if (e.target === legalModal) legalModal.classList.remove('modal--open');
        });
    }
}

function renderAll() {
    try { applyModuleVisibility(); } catch (e) { console.error('applyModuleVisibility:', e); }
    try { renderCalendar(); } catch (e) { console.error('renderCalendar:', e); }
    try { renderTomorrowBanner(); } catch (e) { console.error('renderTomorrowBanner:', e); }
    try { renderStats(); } catch (e) { console.error('renderStats:', e); }
    try { renderGymView(); } catch (e) { console.error('renderGymView:', e); }
    try { renderCycleView(); } catch (e) { console.error('renderCycleView:', e); }
    try { renderWallet(); } catch (e) { console.error('renderWallet:', e); }
    try { renderPiggyBank(); } catch (e) { console.error('renderPiggyBank:', e); }
    try { renderFixedExpenses(); } catch (e) { console.error('renderFixedExpenses:', e); }
    try { renderDebts(); } catch (e) { console.error('renderDebts:', e); }
    try { renderTasksView(); } catch (e) { console.error('renderTasksView:', e); }
    try { renderShiftsConfigList(); } catch (e) { console.error('renderShiftsConfigList:', e); }
    try { renderPatternGenerator(); } catch (e) { console.error('renderPatternGenerator:', e); }
}

async function switchTab(targetTabId) {
    if (targetTabId === 'walletView' && state.statsPin && !state.statsUnlocked) {
        const entered = await promptDialog('Introduce tu PIN de 4 dígitos:', { title: '🔒 Finanzas protegidas', type: 'password', inputMode: 'numeric', maxLength: 8 });
        if (entered === null) return;
        if (!await verifyPin(entered.trim(), state.statsPin)) {
            showToast('PIN incorrecto.', 'error');
            return;
        }
        // Migra PINs antiguos guardados en texto plano a hash
        if (!String(state.statsPin).startsWith('sha256:')) {
            state.statsPin = await hashPin(entered.trim());
            saveState();
        }
        state.statsUnlocked = true;
        updatePinUI();
    }

    if (targetTabId !== 'calendarView' && state.isBatchMode) {
        toggleBatchMode(false);
    }

    document.querySelectorAll('.bottom-nav__item').forEach(b => {
        b.classList.toggle('bottom-nav__item--active', b.dataset.tab === targetTabId);
    });
    document.querySelectorAll('.view').forEach(v => {
        v.classList.toggle('view--active', v.id === targetTabId);
    });
}

function bindGlobalEvents() {
    document.querySelectorAll('.bottom-nav__item').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('btnThemeToggle').addEventListener('click', () => {
        state.theme = state.theme === 'light' ? 'dark' : 'light';
        applyTheme();
        saveState();
    });

    document.getElementById('btnPrevMonth').addEventListener('click', () => {
        changeMonth(-1);
    });

    document.getElementById('btnNextMonth').addEventListener('click', () => {
        changeMonth(1);
    });

    document.getElementById('btnTodayMonth').addEventListener('click', () => {
        const now = new Date();
        state.currentYear = now.getFullYear();
        state.currentMonth = now.getMonth();
        renderAll();
    });

    document.getElementById('btnClearMonth').addEventListener('click', async () => {
        if (!await confirmDialog('¿Vaciar todos los días de este mes?', { danger: true, confirmText: 'Vaciar' })) return;
        const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
        Object.keys(state.daysData).forEach(k => { if (k.startsWith(prefix)) delete state.daysData[k]; });
        state.createdIphoneAlarms = [];
        saveState();
        renderAll();
    });

    document.getElementById('btnExportBackup').addEventListener('click', () => {
        const blob = new Blob([localStorage.getItem(STORAGE_KEY) || '{}'], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `shifterpro_backup_${state.currentYear}_${state.currentMonth + 1}.json`;
        a.click();
    });

    document.getElementById('btnImportBackup').addEventListener('click', () => {
        document.getElementById('inputImportBackup').click();
    });

    document.getElementById('inputImportBackup').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const parsed = JSON.parse(ev.target.result);
                if (!parsed || typeof parsed !== 'object' || !parsed.daysData || typeof parsed.daysData !== 'object') {
                    return showToast('Archivo no válido.', 'error');
                }
                const ok = await confirmDialog('Se reemplazarán todos los datos actuales por los de la copia. ¿Continuar?', { title: 'Restaurar copia', confirmText: 'Restaurar', danger: true });
                if (!ok) return;
                saveAutoBackup('Antes de restaurar una copia (.json)', JSON.parse(JSON.stringify(getSerializableState())));
                applyParsedState(parsed);
                saveState();
                applyTheme();
                updatePinUI();
                updateProfileUI();
                renderAll();
                showToast('Copia restaurada.', 'success');
            } catch {
                showToast('Error leyendo archivo.', 'error');
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    });

    // Copias automáticas guardadas antes de cada sincronización: se ofrecen de la más reciente a la más antigua
    document.getElementById('btnRestoreAutoBackup').addEventListener('click', async () => {
        const backups = listAutoBackups();
        if (!backups.length) return showToast('Todavía no hay copias automáticas en este dispositivo.', 'error');
        for (let i = 0; i < backups.length; i++) {
            const b = backups[i];
            const when = new Date(b.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
            const isLast = i === backups.length - 1;
            const ok = await confirmDialog(
                `Copia ${i + 1} de ${backups.length} · ${when}\n${b.reason}\n\n` +
                `${b.days} días con datos en el calendario, ${b.dayNotes} con notas.\n\n` +
                '¿Restaurar esta copia? Se reemplazarán los datos actuales (y se guardará antes una copia de ellos).',
                { title: 'Recuperar copia automática', confirmText: 'Restaurar esta', cancelText: isLast ? 'Cancelar' : 'Ver una anterior' }
            );
            if (!ok) continue;
            saveAutoBackup('Antes de restaurar una copia automática', JSON.parse(JSON.stringify(getSerializableState())));
            applyParsedState(b.data);
            saveState();
            applyTheme();
            updatePinUI();
            updateProfileUI();
            renderAll();
            return showToast('Copia restaurada.', 'success');
        }
    });

    document.getElementById('btnExportICS').addEventListener('click', () => {
        const keys = Object.keys(state.daysData);
        if (!keys.length) return showToast('No hay turnos guardados.', 'error');
        const ics = buildIcs(state.daysData, state.shifts);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
        a.download = 'shifterpro_turnos.ics';
        a.click();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    registerRenderAllHook(renderAll);
    registerSwitchTabHook(switchTab);

    loadState();
    applyTheme();
    updatePinUI();
    updateProfileUI();

    initStickerSelector();
    initDayQuickPalette();
    initColorPalette();
    initPatternDefaultDate();

    bindGlobalEvents();
    bindCloudEvents();
    bindCalendarEvents();
    bindFinanceEvents();
    bindGymEvents();
    bindCycleEvents();
    bindTaskEvents();
    bindShiftEvents();
    initSettingsModal();
    initLegalModal();
    bindYearSummaryEvents();
    applyModuleVisibility();

    document.querySelectorAll('.app-version-text').forEach(el => {
        el.textContent = APP_VERSION;
    });

    initCloudSync();
    renderAll();
    registerServiceWorker();
    startReminderLoop();
});

function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    const register = () => {
        navigator.serviceWorker.register('./sw.js').then(reg => {
            // Cuando hay una versión nueva lista, avisa para recargar
            reg.addEventListener('updatefound', () => {
                const worker = reg.installing;
                if (!worker) return;
                worker.addEventListener('statechange', () => {
                    if (worker.state === 'activated' && hadController) {
                        showToast('ShifterPro se ha actualizado. Recarga para ver la nueva versión.', 'success', 6000);
                    }
                });
            });
        }).catch(err => console.warn('Service worker no registrado:', err));
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
}
