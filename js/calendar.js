import {
    state,
    COLOR_PALETTE,
    STICKERS,
    saveState,
    getContrastText,
    formatDateKey,
    triggerRenderAll
} from './state.js';
import { showToast, confirmDialog, escapeHtml } from './utils.js';

import { getDayCycleStatus } from './cycle.js';
import { getHolidayName } from './payroll.js';

export function renderCalendar() {
    const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    document.getElementById('currentMonthLabel').textContent = `${months[state.currentMonth]} ${state.currentYear}`;

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    const firstDay = new Date(state.currentYear, state.currentMonth, 1).getDay();
    const offset = (firstDay === 0) ? 6 : firstDay - 1;
    const totalDays = new Date(state.currentYear, state.currentMonth + 1, 0).getDate();

    const now = new Date();
    const todayKey = formatDateKey(now.getFullYear(), now.getMonth(), now.getDate());

    // 1. Días del mes anterior (visibles con claridad y clickeables para crear en ese mes)
    const prevMonthLastDate = new Date(state.currentYear, state.currentMonth, 0);
    const prevYear = prevMonthLastDate.getFullYear();
    const prevMonth = prevMonthLastDate.getMonth();
    const prevTotalDays = prevMonthLastDate.getDate();

    for (let i = 0; i < offset; i++) {
        const prevDay = prevTotalDays - offset + 1 + i;
        const prevDateKey = formatDateKey(prevYear, prevMonth, prevDay);
        const prevInfo = state.daysData[prevDateKey];
        const cell = document.createElement('div');
        cell.className = 'day-cell day-cell--other-month day-cell--prev-month';
        cell.title = `Mes anterior: ${prevDay}/${prevMonth + 1}/${prevYear} (Toca para ir y crear)`;
        if (prevDateKey === todayKey) cell.classList.add('day-cell--today');

        paintCell(cell, prevDay, prevInfo, prevDateKey);
        markHoliday(cell, prevDateKey);

        cell.addEventListener('click', () => {
            // Navega directamente al mes anterior y abre la casilla para editar/crear
            state.currentYear = prevYear;
            state.currentMonth = prevMonth;
            saveState();
            triggerRenderAll();
            openDayModal(prevDateKey);
        });

        grid.appendChild(cell);
    }

    // 2. Días del mes actual
    for (let day = 1; day <= totalDays; day++) {
        const dateKey = formatDateKey(state.currentYear, state.currentMonth, day);
        const info = state.daysData[dateKey];
        const cell = document.createElement('div');
        cell.className = 'day-cell';
        if (dateKey === todayKey) cell.classList.add('day-cell--today');

        // Modo Selección Múltiple
        if (state.isBatchMode) {
            cell.classList.add('day-cell--batch-mode');
            if (state.batchSelectedDates.includes(dateKey)) {
                cell.classList.add('day-cell--batch-selected');
            }
        }

        // Filtro visual rápido
        if (state.calendarFilter !== 'ALL') {
            let matches = false;
            if (state.calendarFilter === 'WORK') {
                matches = info && ((Number(info.hours) || 0) > 0 || (Number(info.extraHours) || 0) > 0 || ['M', 'A', 'N'].includes(info.shiftId));
            } else if (state.calendarFilter === 'GYM') {
                matches = info && Boolean(info.workoutGroup);
            } else if (state.calendarFilter === 'NOTES') {
                matches = info && Boolean(info.customText && info.customText.trim() !== '');
            }
            if (!matches) cell.classList.add('day-cell--dimmed');
        }

        paintCell(cell, day, info, dateKey);
        markHoliday(cell, dateKey);
        cell.addEventListener('click', () => {
            if (state.isBatchMode) {
                toggleBatchDate(dateKey, cell);
            } else {
                openDayModal(dateKey);
            }
        });
        grid.appendChild(cell);
    }

    // 3. Días del mes siguiente (completa la semana en cuadrícula limpia y clickeables para crear)
    const totalRendered = offset + totalDays;
    const remainingSlots = (totalRendered % 7 === 0) ? 0 : 7 - (totalRendered % 7);
    if (remainingSlots > 0) {
        const nextMonthDate = new Date(state.currentYear, state.currentMonth + 1, 1);
        const nextYear = nextMonthDate.getFullYear();
        const nextMonth = nextMonthDate.getMonth();

        for (let nextDay = 1; nextDay <= remainingSlots; nextDay++) {
            const nextDateKey = formatDateKey(nextYear, nextMonth, nextDay);
            const nextInfo = state.daysData[nextDateKey];
            const cell = document.createElement('div');
            cell.className = 'day-cell day-cell--other-month day-cell--next-month';
            cell.title = `Mes siguiente: ${nextDay}/${nextMonth + 1}/${nextYear} (Toca para ir y crear)`;
            if (nextDateKey === todayKey) cell.classList.add('day-cell--today');

            paintCell(cell, nextDay, nextInfo, nextDateKey);
        markHoliday(cell, nextDateKey);

            cell.addEventListener('click', () => {
                // Navega directamente al mes siguiente y abre la casilla para editar/crear
                state.currentYear = nextYear;
                state.currentMonth = nextMonth;
                saveState();
                triggerRenderAll();
                openDayModal(nextDateKey);
            });

            grid.appendChild(cell);
        }
    }

    renderCalendarSummaryAndUpcoming();
}

function renderCalendarSummaryAndUpcoming() {
    const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
    let workedDays = 0;
    let totalHours = 0;
    let gymSessions = 0;

    Object.keys(state.daysData).filter(k => k.startsWith(prefix)).forEach(k => {
        const d = state.daysData[k];
        const h = (Number(d.hours) || 0) + (Number(d.extraHours) || 0);
        if (h > 0 || (Number(d.shiftPlus) || 0) > 0) workedDays++;
        totalHours += h;
        if (state.gymEnabled !== false && d.workoutGroup) gymSessions++;
    });

    // Contador anual de vacaciones (turnos marcados con 'V' en el año actual)
    const yearPrefix = `${state.currentYear}-`;
    let usedVacations = 0;
    Object.keys(state.daysData).filter(k => k.startsWith(yearPrefix)).forEach(k => {
        if (state.daysData[k]?.shiftId === 'V') usedVacations++;
    });
    const totalVacations = Number(state.profile?.vacationDays) || 30;
    const remainingVacations = Math.max(0, totalVacations - usedVacations);

    document.getElementById('calSumDays').textContent = `${workedDays} d`;
    document.getElementById('calSumHours').textContent = `${totalHours} h`;
    document.getElementById('calSumGym').textContent = `${gymSessions}`;
    document.getElementById('calSumVacations').textContent = `${remainingVacations} / ${totalVacations}`;

    // Agenda Próximos 7 días
    const listEl = document.getElementById('upcomingWeekList');
    if (!listEl) return;
    listEl.innerHTML = '';

    const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const today = new Date();

    for (let i = 0; i < 7; i++) {
        const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
        const key = formatDateKey(d.getFullYear(), d.getMonth(), d.getDate());
        const info = state.daysData[key];
        const shift = (info && state.shifts[info.shiftId]) ? state.shifts[info.shiftId] : state.shifts.NONE;

        const row = document.createElement('div');
        row.className = 'upcoming-row';

        const dayLabel = i === 0 ? `Hoy · ${dayNames[d.getDay()]} ${d.getDate()}` : `${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
        const hasShift = shift && shift.id !== 'NONE';
        const badgeText = hasShift ? shift.short : '—';
        const badgeStyle = hasShift
            ? `background:${shift.color}; color:${shift.textColor || getContrastText(shift.color)}; border:none;`
            : '';

        const details = [];
        if (hasShift) details.push(`${shift.name} (${info.startTime || shift.startTime})`);
        if (info?.alarmEnabled && info?.alarmTime) details.push(`⏰ ${info.alarmTime}`);
        if (info?.customText) details.push(info.customText);
        const subText = details.length > 0 ? escapeHtml(details.join(' · ')) : 'Sin actividad programada';

        const gymPill = (state.gymEnabled !== false && info?.workoutGroup) ? `<span class="gym-pill">${escapeHtml(info.workoutGroup)}</span>` : '';

        row.innerHTML = `
            <div class="upcoming-row__left">
                <div class="upcoming-row__badge" style="${badgeStyle}">${badgeText}</div>
                <div class="upcoming-row__info">
                    <span class="upcoming-row__day">${dayLabel}</span>
                    <span class="upcoming-row__sub">${subText}</span>
                </div>
            </div>
            <div class="upcoming-row__right">
                ${gymPill}
            </div>
        `;

        row.addEventListener('click', () => openDayModal(key));
        listEl.appendChild(row);
    }
}

export function renderTomorrowBanner() {
    const tmr = new Date();
    tmr.setDate(tmr.getDate() + 1);
    const key = formatDateKey(tmr.getFullYear(), tmr.getMonth(), tmr.getDate());
    const info = state.daysData[key];
    const banner = document.getElementById('tomorrowBanner');

    if (info && (info.shiftId !== 'NONE' || info.alarmEnabled || (state.gymEnabled !== false && info.workoutGroup))) {
        const shiftName = state.shifts[info.shiftId] ? state.shifts[info.shiftId].name : 'Jornada';
        const alarmTxt = info.alarmEnabled ? ` · Alarma ${info.alarmTime}` : '';
        const gymTxt = (state.gymEnabled !== false && info.workoutGroup) ? ` · Gym: ${info.workoutGroup}` : '';
        banner.innerHTML = `<strong>Mañana (${escapeHtml(shiftName)}):</strong> Entrada ${escapeHtml(info.startTime || state.shifts[info.shiftId]?.startTime || "")}${escapeHtml(alarmTxt)}${escapeHtml(gymTxt)}`;
    } else {
        banner.innerHTML = `<span>Mañana sin turno ni alarma programada</span>`;
    }
}

export function getAdaptedFontSize(customText, requestedSize) {
    const base = Number(requestedSize) || 13;
    const len = (customText || '').trim().length;
    if (len === 0) return base;
    if (len <= 4) return base;
    if (len <= 8) return base > 15 ? 15 : base;
    if (len <= 14) return Math.min(base, 13);
    return Math.min(base, 11);
}

function markHoliday(cell, dateKey) {
    const name = getHolidayName(dateKey, { showNational: state.showNationalHolidays !== false, customHolidays: state.customHolidays });
    if (!name) return;
    cell.classList.add('day-cell--holiday');
    cell.title = `🎉 Festivo: ${name}` + (cell.title ? `\n${cell.title}` : '');
    cell.setAttribute('aria-label', `${dateKey}, festivo: ${name}`);
}

export function paintCell(cellEl, dayNumber, info, explicitDateKey) {
    try {
        cellEl.innerHTML = '';
        cellEl.classList.remove('day-cell--dual', 'day-cell--chip', 'day-cell--filled');
        const dKey = explicitDateKey || formatDateKey(state.currentYear, state.currentMonth, dayNumber);
        const shift = (info && state.shifts && state.shifts[info.shiftId]) ? state.shifts[info.shiftId] : (state.shifts?.NONE || { id: 'NONE', name: 'Ninguno', short: '-', color: '#ffffff' });

    const hasText1 = Boolean(info && info.customText && info.customText.trim() !== '');
    const text2 = (info && info.secondaryText) ? info.secondaryText.trim() : '';
    const hasText2 = text2 !== '';
    const hasShiftLetter = Boolean(shift && shift.id !== 'NONE' && shift.short && shift.short !== '-');

    // Comprobar si la casilla tiene 2 cosas (Texto 1 + Texto 2, o Turno + Texto 2)
    const isDual = hasText2 && (hasText1 || hasShiftLetter);
    if (isDual) {
        cellEl.classList.add('day-cell--dual');
        cellEl.style.backgroundColor = 'transparent';
        cellEl.style.color = '';

        const color1 = (info && info.useCustomColor && info.customBgColor) ? info.customBgColor : (hasShiftLetter ? shift.color : '#ef4444');
        const txtColor1 = getContrastText(color1);
        const color2 = (info && info.secondaryBgColor) ? info.secondaryBgColor : '#7c3aed';
        const txtColor2 = getContrastText(color2);

        // MITAD 1 (SUPERIOR)
        const halfTop = document.createElement('div');
        halfTop.className = 'day-cell__half day-cell__half--top';
        halfTop.style.backgroundColor = color1;
        halfTop.style.color = txtColor1;

        const topRow = document.createElement('div');
        topRow.className = 'day-cell__top';

        const topLeft = document.createElement('div');
        topLeft.className = 'day-cell__top-left';

        if (info && info.sticker) {
            const stickerMini = document.createElement('span');
            stickerMini.className = 'day-cell__sticker-mini';
            stickerMini.textContent = info.sticker;
            topLeft.appendChild(stickerMini);
        }

        if (info && info.alarmEnabled && info.alarmTime) {
            const alarmBadge = document.createElement('span');
            alarmBadge.className = 'day-cell__alarm';
            alarmBadge.textContent = info.alarmTime;
            topLeft.appendChild(alarmBadge);
        }

        if (state.cycle && state.cycle.enabled && state.cycle.showOnCalendar) {
            const cycleStatus = getDayCycleStatus(dKey);
            if (cycleStatus) {
                const cycleBadge = document.createElement('span');
                cycleBadge.className = 'day-cell__cycle-dot';
                if (cycleStatus.isRecordedPeriod) {
                    cycleBadge.textContent = state.cycle.discreetMode ? '🌸' : '🩸';
                    cycleBadge.title = 'Periodo registrado';
                    topLeft.appendChild(cycleBadge);
                } else if (cycleStatus.isPredictedPeriod) {
                    cycleBadge.className += ' day-cell__cycle-dot--pred';
                    cycleBadge.textContent = state.cycle.discreetMode ? '·' : '🩸';
                    cycleBadge.title = 'Periodo previsto';
                    topLeft.appendChild(cycleBadge);
                }
            }
        }
        topRow.appendChild(topLeft);

        const dayNumSpan = document.createElement('span');
        dayNumSpan.className = 'day-cell__num';
        dayNumSpan.textContent = dayNumber;
        topRow.appendChild(dayNumSpan);

        if (state.isBatchMode && state.batchSelectedDates.includes(dKey)) {
            const checkBadge = document.createElement('span');
            checkBadge.className = 'batch-cell-check';
            checkBadge.textContent = '✓';
            topRow.appendChild(checkBadge);
        }

        halfTop.appendChild(topRow);

        const bodyTop = document.createElement('div');
        bodyTop.className = 'day-cell__half-body';
        const text1 = hasText1 ? info.customText : (shift.short || shift.name);
        const note1 = document.createElement('span');
        note1.className = 'day-cell__note day-cell__note--dual';
        const adaptedSize1 = getAdaptedFontSize(text1, info ? info.fontSize : 13);
        note1.style.setProperty('--note-font-size', `${adaptedSize1}px`);
        note1.textContent = text1;
        bodyTop.appendChild(note1);
        halfTop.appendChild(bodyTop);

        cellEl.appendChild(halfTop);

        // MITAD 2 (INFERIOR)
        const halfBottom = document.createElement('div');
        halfBottom.className = 'day-cell__half day-cell__half--bottom';
        halfBottom.style.backgroundColor = color2;
        halfBottom.style.color = txtColor2;

        const bodyBottom = document.createElement('div');
        bodyBottom.className = 'day-cell__half-body';
        const note2 = document.createElement('span');
        note2.className = 'day-cell__note day-cell__note--dual';
        const adaptedSize2 = getAdaptedFontSize(text2, info ? info.fontSize : 13);
        note2.style.setProperty('--note-font-size', `${adaptedSize2}px`);
        note2.textContent = text2;
        bodyBottom.appendChild(note2);
        halfBottom.appendChild(bodyBottom);

        const botRow = document.createElement('div');
        botRow.className = 'day-cell__bottom';

        if (info && info.secondarySticker) {
            const sticker2 = document.createElement('span');
            sticker2.className = 'day-cell__sticker-mini';
            sticker2.textContent = info.secondarySticker;
            botRow.appendChild(sticker2);
        } else {
            const spacer = document.createElement('span');
            botRow.appendChild(spacer);
        }

        const totalH = (info ? (Number(info.hours) || 0) + (Number(info.extraHours) || 0) : 0);
        if (info && Number(info.extraHours) > 0) {
            const extraTag = document.createElement('span');
            extraTag.className = 'extra-pill';
            extraTag.textContent = 'EXTRA';
            botRow.appendChild(extraTag);
        } else if (state.gymEnabled !== false && info && info.workoutGroup) {
            const gymTag = document.createElement('span');
            gymTag.className = 'gym-pill';
            gymTag.textContent = info.workoutGroup;
            botRow.appendChild(gymTag);
        } else if (hasText1 && hasShiftLetter) {
            const miniShift = document.createElement('span');
            miniShift.className = 'mini-shift-tag';
            miniShift.textContent = shift.short;
            botRow.appendChild(miniShift);
        } else if (totalH > 0) {
            const hSpan = document.createElement('span');
            hSpan.className = 'hours-tag';
            hSpan.textContent = `${totalH}h`;
            botRow.appendChild(hSpan);
        }

        halfBottom.appendChild(botRow);
        cellEl.appendChild(halfBottom);
        return;
    }

    let bgColor = '';
    let txtColor = '';
    const hasCustomText = Boolean(info && info.customText && info.customText.trim() !== '');
    const showsText = hasCustomText && (Boolean(info.prioritizeText) || !hasShiftLetter);
    // Modo ficha: turno sin color personalizado ni texto → celda neutra con el turno como ficha de color
    const chipMode = hasShiftLetter && !showsText && !(info && info.useCustomColor && info.customBgColor);
    cellEl.classList.toggle('day-cell--chip', chipMode);
    if (info && info.useCustomColor && info.customBgColor) {
        bgColor = info.customBgColor;
        txtColor = getContrastText(bgColor);
    } else if (shift && shift.id !== 'NONE' && !chipMode) {
        bgColor = shift.color;
        txtColor = shift.textColor || getContrastText(shift.color);
    }

    cellEl.style.backgroundColor = bgColor;
    cellEl.style.color = txtColor;
    cellEl.classList.toggle('day-cell--filled', Boolean(bgColor));

    const top = document.createElement('div');
    top.className = 'day-cell__top';

    const topLeft = document.createElement('div');
    topLeft.className = 'day-cell__top-left';

    if (info && info.sticker) {
        const stickerMini = document.createElement('span');
        stickerMini.className = 'day-cell__sticker-mini';
        stickerMini.textContent = info.sticker;
        topLeft.appendChild(stickerMini);
    }

    if (info && info.alarmEnabled && info.alarmTime) {
        const alarmBadge = document.createElement('span');
        alarmBadge.className = 'day-cell__alarm';
        alarmBadge.textContent = info.alarmTime;
        topLeft.appendChild(alarmBadge);
    }

    if (state.cycle && state.cycle.enabled && state.cycle.showOnCalendar) {
        const cycleStatus = getDayCycleStatus(dKey);
        if (cycleStatus) {
            const cycleBadge = document.createElement('span');
            cycleBadge.className = 'day-cell__cycle-dot';
            if (cycleStatus.isRecordedPeriod) {
                cycleBadge.textContent = state.cycle.discreetMode ? '🌸' : '🩸';
                cycleBadge.title = 'Periodo registrado';
                topLeft.appendChild(cycleBadge);
            } else if (cycleStatus.isPredictedPeriod) {
                cycleBadge.className += ' day-cell__cycle-dot--pred';
                cycleBadge.textContent = state.cycle.discreetMode ? '·' : '🩸';
                cycleBadge.title = 'Periodo previsto';
                topLeft.appendChild(cycleBadge);
            }
        }
    }

    top.appendChild(topLeft);

    const dayNumSpan = document.createElement('span');
    dayNumSpan.className = 'day-cell__num';
    dayNumSpan.textContent = dayNumber;
    top.appendChild(dayNumSpan);

    if (state.isBatchMode && state.batchSelectedDates.includes(dKey)) {
        const checkBadge = document.createElement('span');
        checkBadge.className = 'batch-cell-check';
        checkBadge.textContent = '✓';
        top.appendChild(checkBadge);
    }

    cellEl.appendChild(top);

    const middle = document.createElement('div');
    middle.className = 'day-cell__middle';

    const hasText = info && info.customText && info.customText.trim() !== '';
    const prioritize = info ? info.prioritizeText : true;

    if (hasText && (prioritize || !hasShiftLetter)) {
        const noteSpan = document.createElement('span');
        noteSpan.className = 'day-cell__note';
        const adaptedSize = getAdaptedFontSize(info.customText, info.fontSize);
        noteSpan.style.setProperty('--note-font-size', `${adaptedSize}px`);
        noteSpan.textContent = info.customText;
        middle.appendChild(noteSpan);
    } else if (hasShiftLetter) {
        const letterSpan = document.createElement('span');
        letterSpan.className = 'day-cell__letter';
        const txt = (shift.short || '').trim();
        if (txt.length >= 3) {
            letterSpan.style.fontSize = '0.90rem';
            letterSpan.style.letterSpacing = '-0.4px';
        } else if (txt.length === 2) {
            letterSpan.style.fontSize = '1.08rem';
        }
        letterSpan.textContent = txt;
        if (chipMode) {
            letterSpan.style.backgroundColor = shift.color;
            letterSpan.style.color = shift.textColor || getContrastText(shift.color);
        }
        middle.appendChild(letterSpan);
    }
    cellEl.appendChild(middle);

    const bottom = document.createElement('div');
    bottom.className = 'day-cell__bottom';

    if (info && Number(info.extraHours) > 0) {
        const extraTag = document.createElement('span');
        extraTag.className = 'extra-pill';
        extraTag.textContent = 'EXTRA';
        bottom.appendChild(extraTag);
    } else if (state.gymEnabled !== false && info && info.workoutGroup) {
        const gymTag = document.createElement('span');
        gymTag.className = 'gym-pill';
        gymTag.textContent = info.workoutGroup;
        bottom.appendChild(gymTag);
    } else if (hasText && prioritize && hasShiftLetter) {
        const miniShift = document.createElement('span');
        miniShift.className = 'mini-shift-tag';
        miniShift.textContent = shift.short;
        bottom.appendChild(miniShift);
    }

    const totalH = (info ? (Number(info.hours) || 0) + (Number(info.extraHours) || 0) : 0);
    if (totalH > 0) {
        const hSpan = document.createElement('span');
        hSpan.className = 'hours-tag';
        hSpan.textContent = `${totalH}h`;
        bottom.appendChild(hSpan);
    } else if (info && info.creatineTaken) {
        const crSpan = document.createElement('span');
        crSpan.className = 'hours-tag';
        crSpan.textContent = 'CR';
        bottom.appendChild(crSpan);
    }

    cellEl.appendChild(bottom);
    } catch (cellErr) {
        console.error('Error rendering cell:', dayNumber, cellErr);
        cellEl.innerHTML = `<div class="day-cell__top"><span class="day-cell__num">${dayNumber}</span></div>`;
    }
}

function renderShiftCardsInModal() {
    const container = document.getElementById('modalShiftSelector');
    container.innerHTML = '';

    Object.values(state.shifts).forEach(shift => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shift-card-btn';
        if (state.modalSelectedShift === shift.id) btn.classList.add('shift-card-btn--active');

        if (shift.id !== 'NONE') {
            btn.style.backgroundColor = shift.color;
            btn.style.color = shift.textColor || getContrastText(shift.color);
        }

        btn.innerHTML = `
            <span class="shift-card-btn__short">${escapeHtml(shift.short)}</span>
            <span class="shift-card-btn__name">${escapeHtml(shift.name)}</span>
        `;

        btn.addEventListener('click', () => {
            state.modalSelectedShift = shift.id;
            document.getElementById('dayHours').value = shift.defaultHours ?? 0;
            document.getElementById('dayStartTime').value = shift.startTime || '08:00';
            document.getElementById('dayAlarmTime').value = shift.alarmTime || '06:00';
            document.getElementById('dayHourlyRate').value = (Number(shift.customRate) > 0) ? shift.customRate : state.hourlyRate;
            document.getElementById('dayShiftPlus').value = Number(shift.shiftPlus) || 0;
            updateAlarmHintText();
            updateGymSuggestionHint();
            renderShiftCardsInModal();
            updateLivePreview();
        });

        container.appendChild(btn);
    });
}

function updateGymSuggestionHint() {
    const start = document.getElementById('dayStartTime').value || '08:00';
    const hour = parseInt(start.split(':')[0], 10);
    const hintEl = document.getElementById('gymTimeSuggestionHint');
    if (state.modalSelectedShift === 'NONE' || state.modalSelectedShift === 'L' || state.modalSelectedShift === 'V') {
        hintEl.textContent = 'Día libre: ideal 11:00 o 18:00';
    } else if (hour < 12) {
        hintEl.textContent = 'Turno mañana: ideal 17:30';
    } else if (hour >= 12 && hour < 19) {
        hintEl.textContent = 'Turno tarde: ideal 10:00';
    } else {
        hintEl.textContent = 'Turno noche: ideal 18:00';
    }
}

function updateAlarmHintText() {
    const shift = state.shifts[state.modalSelectedShift] || state.shifts.NONE;
    const start = document.getElementById('dayStartTime').value || '08:00';
    const hint = document.getElementById('alarmShiftHint');
    hint.textContent = shift.id !== 'NONE'
        ? `Turno ${shift.name}: entras a las ${start}. Elige despertador:`
        : `Entras a las ${start}. Elige despertador:`;
}

export const EMOJI_CATALOG = [
    // Trabajo & Turnos
    { emoji: '💼', cat: 'work', name: 'maletin maleta trabajo oficina empleo laboral' },
    { emoji: '🏢', cat: 'work', name: 'edificio oficina empresa trabajo centro' },
    { emoji: '🚗', cat: 'work', name: 'coche auto viaje ruta volante' },
    { emoji: '🚌', cat: 'work', name: 'bus autobus transporte ruta trayecto' },
    { emoji: '🕒', cat: 'work', name: 'reloj hora turno tiempo puntual horario' },
    { emoji: '⏰', cat: 'work', name: 'despertador alarma madrugar reloj entrada' },
    { emoji: '💻', cat: 'work', name: 'portatil ordenador pc teletrabajo programar informatica' },
    { emoji: '📱', cat: 'work', name: 'movil telefono llamada mensaje whatsapp' },
    { emoji: '🔧', cat: 'work', name: 'herramienta llave taller mecanico reparar averia' },
    { emoji: '📦', cat: 'work', name: 'paquete envio entrega mensajero cajas almacen' },
    { emoji: '🛡️', cat: 'work', name: 'seguridad guardia proteccion escudo' },
    { emoji: '👷', cat: 'work', name: 'obrero obra construccion operario casco' },
    { emoji: '👨‍⚕️', cat: 'work', name: 'medico doctor enfermero hospital bata guardia' },
    { emoji: '👮', cat: 'work', name: 'policia seguridad vigilancia agente patrulla' },
    { emoji: '⚡', cat: 'work', name: 'rayo electricista energia guardia urgencia voltio' },
    { emoji: '📄', cat: 'work', name: 'documento contrato papel factura nomina informe tramite' },
    { emoji: '📞', cat: 'work', name: 'telefono atencion llamada guardia centralita' },
    { emoji: '🧰', cat: 'work', name: 'caja herramientas taller bricolaje reparacion' },
    { emoji: '🏪', cat: 'work', name: 'tienda comercio supermercado turno apertura cajero' },
    { emoji: '🚚', cat: 'work', name: 'camion reparto logistica carga transporte furgon' },
    { emoji: '💰', cat: 'work', name: 'dinero bolsa sueldo extra cobro propina bote' },
    { emoji: '💶', cat: 'work', name: 'euro billete pago nomina cash efectivo' },

    // Salud & Citas
    { emoji: '🏥', cat: 'health', name: 'hospital clinica urgencias centro salud ambulatorio' },
    { emoji: '💊', cat: 'health', name: 'pastilla medicamento farmacia capsula receta dosis' },
    { emoji: '🩺', cat: 'health', name: 'fonendo estetoscopio doctor medico cita consulta auscultar' },
    { emoji: '💉', cat: 'health', name: 'inyeccion vacuna analisis sangre jeringa pinchazo' },
    { emoji: '🧘', cat: 'health', name: 'yoga meditar relax salud mental estirar pilates zen' },
    { emoji: '🦷', cat: 'health', name: 'diente dentista muela boca empaste revision' },
    { emoji: '🩹', cat: 'health', name: 'tirita cura herida fisio golpe venda golpe dolor' },
    { emoji: '🚑', cat: 'health', name: 'ambulancia emergencia urgencias traslado' },
    { emoji: '🧼', cat: 'health', name: 'jabon limpieza higiene ducha aseo' },
    { emoji: '🧬', cat: 'health', name: 'adn analisis test laboratorio muestra' },
    { emoji: '🩸', cat: 'health', name: 'sangre periodo regla donar gota menstruacion' },
    { emoji: '🤒', cat: 'health', name: 'enfermo fiebre resfriado baja gripe malo termometro' },
    { emoji: '👁️', cat: 'health', name: 'ojo vista oculista optica gafas revision optico' },
    { emoji: '🧠', cat: 'health', name: 'cerebro mente psicologo terapia estres consulta psiquiatra' },
    { emoji: '🐾', cat: 'health', name: 'veterinario perro gato mascota huella animal peluqueria canina' },

    // Gym & Deporte
    { emoji: '🏋️', cat: 'sport', name: 'pesas gym gimnasio entreno fitness fuerza musculacion press sentadilla barra' },
    { emoji: '⚽', cat: 'sport', name: 'futbol partido balon pachanga liga' },
    { emoji: '🏀', cat: 'sport', name: 'baloncesto basket canasta tiro' },
    { emoji: '🎾', cat: 'sport', name: 'tenis padel raqueta partido pista peloteo' },
    { emoji: '🏃', cat: 'sport', name: 'correr running cardio trotar atletismo series zapatillas' },
    { emoji: '🚴', cat: 'sport', name: 'bici bicicleta ciclismo ruta spinning pedales btt' },
    { emoji: '🥊', cat: 'sport', name: 'boxeo saco guante combate sparring artes marciales box' },
    { emoji: '🏊', cat: 'sport', name: 'natacion piscina nadar agua largos estilo' },
    { emoji: '🧗', cat: 'sport', name: 'escalada rocodromo montana bloque via arnes' },
    { emoji: '🥋', cat: 'sport', name: 'artes marciales judo karate tatami bjj cinta kimono' },
    { emoji: '🏆', cat: 'sport', name: 'trofeo copa ganador premio torneo campeonato primer puesto' },
    { emoji: '🥇', cat: 'sport', name: 'medalla primero oro campeon record podio victoria' },
    { emoji: '👟', cat: 'sport', name: 'zapatillas deporte running pasos caminata calzado zpas' },
    { emoji: '🥤', cat: 'sport', name: 'batido proteina shaker agua hidratacion creatina preentreno prote' },
    { emoji: '🏐', cat: 'sport', name: 'voleibol voley playa balon red remate' },
    { emoji: '🛹', cat: 'sport', name: 'skate monopatin rampa truco patinar' },

    // Ocio & Fiestas
    { emoji: '🎂', cat: 'fun', name: 'tarta cumple cumpleanos fiesta pastel celebracion aniversario velas cumple' },
    { emoji: '🎉', cat: 'fun', name: 'fiesta confeti celebracion evento fin ano cotillon fiesta' },
    { emoji: '🎁', cat: 'fun', name: 'regalo sorpresa detalle paquete reyes navidad reyes magos cumpleanos' },
    { emoji: '🎈', cat: 'fun', name: 'globo fiesta cumple decoracion celebracion' },
    { emoji: '🍻', cat: 'fun', name: 'cervezas canas bar amigos fiesta beber birras brindis cañas copas' },
    { emoji: '🍺', cat: 'fun', name: 'cerveza jarra birra bar cana' },
    { emoji: '🍷', cat: 'fun', name: 'vino copa cena bar bodega tinto blanco copeo' },
    { emoji: '🍸', cat: 'fun', name: 'copa coctel noche fiesta bar salir discoteca pub' },
    { emoji: '🍹', cat: 'fun', name: 'tropical zumo mojito verano terraza bebida' },
    { emoji: '🎬', cat: 'fun', name: 'cine pelicula serie estrenos film rodaje sesion entradas' },
    { emoji: '🎮', cat: 'fun', name: 'videojuegos consola jugar play partida gaming torneo vicio pc switch xbox' },
    { emoji: '🎵', cat: 'fun', name: 'musica concierto festival cancion disco escuchar banda directos' },
    { emoji: '🎤', cat: 'fun', name: 'microfono karaoke concierto cantar show voz micro' },
    { emoji: '🏖️', cat: 'fun', name: 'playa sol vacaciones verano sombrilla arena mar cala solarium' },
    { emoji: '⛺', cat: 'fun', name: 'camping tienda acampada naturaleza noche vivac campamento' },
    { emoji: '🎳', cat: 'fun', name: 'bolos bolera plan partida bolos strike' },

    // Viajes & Rutas
    { emoji: '✈️', cat: 'travel', name: 'avion vuelo viaje vacaciones aeropuerto destino billete escala despegar' },
    { emoji: '🚆', cat: 'travel', name: 'tren renfe ave cercanias estacion viaje via vagon billete' },
    { emoji: '🛵', cat: 'travel', name: 'moto scooter paseo viaje carretera moto' },
    { emoji: '🚢', cat: 'travel', name: 'barco crucero puerto mar travesia ferry transmediterranea' },
    { emoji: '🏝️', cat: 'travel', name: 'isla vacaciones palmera paraiso caribe canarias baleares resort' },
    { emoji: '🏨', cat: 'travel', name: 'hotel alojamiento reserva habitacion hostal recepcion' },
    { emoji: '🧳', cat: 'travel', name: 'maleta equipaje viaje escapada maletero valija' },
    { emoji: '🗺️', cat: 'travel', name: 'mapa guia turismo ruta destino navegacion gps' },
    { emoji: '🎫', cat: 'travel', name: 'ticket entrada billete pase concierto evento acceso taquilla' },
    { emoji: '⛰️', cat: 'travel', name: 'montana senderismo ruta cumbre naturaleza trekking subida pico' },

    // Avisos & Estudio
    { emoji: '⚠️', cat: 'alert', name: 'aviso alerta peligro atencion advertencia ojo cuidado atencion' },
    { emoji: '❗', cat: 'alert', name: 'exclamacion urgente importante atencion prioridad destacar alerta' },
    { emoji: '🚨', cat: 'alert', name: 'sirena emergencia alarma policial urgencia guardia ambulancia' },
    { emoji: '🔔', cat: 'alert', name: 'campana notificacion recordatorio aviso alerta sonar aviso' },
    { emoji: '📢', cat: 'alert', name: 'megafono anuncio comunicado noticia difusion altavoz' },
    { emoji: '📌', cat: 'alert', name: 'chincheta fijado importante recordar pin marcar chincheta' },
    { emoji: '💡', cat: 'alert', name: 'bombilla idea solucion ocurrencia proyecto inspiracion luz' },
    { emoji: '🔑', cat: 'alert', name: 'llave clave acceso entrada casa taquilla abrir cerradura' },
    { emoji: '🔒', cat: 'alert', name: 'candado bloqueo privado clave seguridad cerrojo proteger' },
    { emoji: '📝', cat: 'alert', name: 'nota apuntes escribir examen tarea lista borrador redactar' },
    { emoji: '📅', cat: 'alert', name: 'calendario fecha cita evento plazo entrega agenda dia' },
    { emoji: '📚', cat: 'alert', name: 'libros estudiar examen biblioteca universidad colegio fp temario libros' },
    { emoji: '📖', cat: 'alert', name: 'libro leer lectura temario tema abrir pagina repaso' },
    { emoji: '🎓', cat: 'alert', name: 'graduacion titulo carrera fin curso clase birrete diploma graduado' },
    { emoji: '📊', cat: 'alert', name: 'grafica estadistica informe evaluacion balance ventas datos' },

    // Emociones & Varios
    { emoji: '⭐', cat: 'feel', name: 'estrella favorito destacado top nota diez brillar estrella' },
    { emoji: '🌟', cat: 'feel', name: 'estrella brillo especial magico lucir resplandor' },
    { emoji: '✨', cat: 'feel', name: 'destellos nuevo limpio brillante magia chispa reluciente' },
    { emoji: '❤️', cat: 'feel', name: 'corazon rojo amor pareja carino pasion querer' },
    { emoji: '💖', cat: 'feel', name: 'corazon brillo querer amor bonito ilusion enamorado' },
    { emoji: '🔥', cat: 'feel', name: 'fuego racha top motivacion a tope calor candela hype fuego' },
    { emoji: '💤', cat: 'feel', name: 'dormir sueno descanso siesta relax zzz cama dormido' },
    { emoji: '😴', cat: 'feel', name: 'cansado sueno dormir descansar agotado reventado sobando' },
    { emoji: '😎', cat: 'feel', name: 'gafas sol guay modo vacaciones crack listo jefe gafas' },
    { emoji: '🥳', cat: 'feel', name: 'celebracion fiesta contento feliz fiesta confeti fieston' },
    { emoji: '👍', cat: 'feel', name: 'bien ok hecho pulgar aprobado aceptado correcto listo aprobado' },
    { emoji: '💪', cat: 'feel', name: 'fuerza animo motivacion brazo poder podemos firme biceps' },
    { emoji: '🎯', cat: 'feel', name: 'diana objetivo meta conseguido foco pleno centro diana' },
    { emoji: '☀️', cat: 'feel', name: 'sol buen dia manana calor despejado buen tiempo soleado' },
    { emoji: '🌧️', cat: 'feel', name: 'lluvia tormenta chubasco paraguas mal tiempo agua lloviendo' },
    { emoji: '❄️', cat: 'feel', name: 'nieve frio helada invierno copo helado' },
    { emoji: '🍀', cat: 'feel', name: 'trebol suerte loteria fortuna azar trebol 4 hojas fortuna' },
    { emoji: '👑', cat: 'feel', name: 'corona rey lider victoria premio ganador reina trono' },

    // Comida & Restaurantes
    { emoji: '🍕', cat: 'food', name: 'pizza cena comida porcion queso restaurante italiano masa' },
    { emoji: '🍔', cat: 'food', name: 'hamburguesa burger comida rapida cena patatas carne buey' },
    { emoji: '🍟', cat: 'food', name: 'patatas fritas snack picoteo tapa bar aperitivo' },
    { emoji: '🍿', cat: 'food', name: 'palomitas cine pelicula sesion sofa maiz ver peli' },
    { emoji: '☕', cat: 'food', name: 'cafe desayuno cafeina bar pausa descanso merienda cortado' },
    { emoji: '🍰', cat: 'food', name: 'tarta pastel dulce postre merienda cumple reposteria' },
    { emoji: '🍫', cat: 'food', name: 'chocolate tableta dulce capricho cacao bombon' },
    { emoji: '🍣', cat: 'food', name: 'sushi japones pescado cena asiatico maki niguiri' },
    { emoji: '🌮', cat: 'food', name: 'taco mexicano comida cena quesadilla nacho fajita' },
    { emoji: '🍦', cat: 'food', name: 'helado verano postre cucurucho tarrina vainilla chocolate' }
];

let emojiCatalogCategory = 'all';
let emojiCatalogSearchQuery = '';

export function openEmojiCatalog() {
    const modal = document.getElementById('emojiCatalogModal');
    if (!modal) return;

    emojiCatalogCategory = 'all';
    emojiCatalogSearchQuery = '';
    const searchInput = document.getElementById('emojiSearchInput');
    if (searchInput) searchInput.value = '';

    syncEmojiCategoryTabs();
    renderEmojiCatalogGrid();
    modal.classList.add('modal--open');

    if (searchInput) {
        setTimeout(() => searchInput.focus(), 150);
    }
}

export function closeEmojiCatalog() {
    const modal = document.getElementById('emojiCatalogModal');
    if (modal) modal.classList.remove('modal--open');
}

function syncEmojiCategoryTabs() {
    document.querySelectorAll('#emojiCategoryTabs .emoji-tab-btn').forEach(btn => {
        btn.classList.toggle('emoji-tab-btn--active', btn.dataset.cat === emojiCatalogCategory);
    });
}

function renderEmojiCatalogGrid() {
    const grid = document.getElementById('emojiCatalogGrid');
    const countEl = document.getElementById('emojiCatalogCount');
    if (!grid) return;
    grid.innerHTML = '';

    const query = (emojiCatalogSearchQuery || '').toLowerCase().trim();
    const filtered = EMOJI_CATALOG.filter(item => {
        const matchesCategory = (emojiCatalogCategory === 'all' || item.cat === emojiCatalogCategory);
        if (!matchesCategory) return false;
        if (!query) return true;
        return item.name.includes(query) || item.emoji.includes(query);
    });

    if (countEl) {
        countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'icono' : 'iconos'}`;
    }

    if (filtered.length === 0) {
        grid.innerHTML = '<div class="emoji-empty-msg">No se encontraron iconos para esa búsqueda. Escribe cualquier emoji libremente en el campo de texto.</div>';
        return;
    }

    filtered.forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'emoji-grid-btn' + (state.modalSelectedSticker === item.emoji ? ' emoji-grid-btn--active' : '');
        btn.textContent = item.emoji;
        btn.title = item.name.split(' ')[0] || item.emoji;
        btn.addEventListener('click', () => {
            state.modalSelectedSticker = item.emoji;
            highlightSelectedSticker();
            updateLivePreview();
            closeEmojiCatalog();
        });
        grid.appendChild(btn);
    });
}

export function initStickerSelector() {
    const list = document.getElementById('stickerList');
    if (!list) return;
    list.innerHTML = '';

    STICKERS.forEach(icon => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sticker-btn';
        btn.textContent = icon === '' ? '—' : icon;
        btn.title = icon === '' ? 'Sin icono' : `Icono ${icon}`;
        btn.addEventListener('click', () => {
            state.modalSelectedSticker = icon;
            highlightSelectedSticker();
            updateLivePreview();
        });
        list.appendChild(btn);
    });

    // Campo de texto libre para pegar o escribir cualquier emoji
    const customInput = document.getElementById('customEmojiInput');
    if (customInput) {
        customInput.value = state.modalSelectedSticker || '';
        customInput.addEventListener('input', (e) => {
            state.modalSelectedSticker = e.target.value.trim();
            highlightSelectedSticker();
            updateLivePreview();
        });
    }

    // Botón borrar icono
    const clearCustomBtn = document.getElementById('btnClearCustomSticker');
    if (clearCustomBtn) {
        clearCustomBtn.addEventListener('click', () => {
            state.modalSelectedSticker = '';
            if (customInput) customInput.value = '';
            highlightSelectedSticker();
            updateLivePreview();
        });
    }

    // Botón abrir catálogo completo de iconos
    const openCatalogBtn = document.getElementById('btnOpenEmojiCatalog');
    if (openCatalogBtn) {
        openCatalogBtn.addEventListener('click', openEmojiCatalog);
    }
}

function highlightSelectedSticker() {
    const list = document.getElementById('stickerList');
    if (!list) return;

    const current = state.modalSelectedSticker || '';
    const buttons = list.querySelectorAll('.sticker-btn:not(.sticker-btn--extra)');

    let matchedInDefaults = false;
    STICKERS.forEach((icon, idx) => {
        const isActive = (current === icon);
        if (isActive) matchedInDefaults = true;
        if (buttons[idx]) buttons[idx].classList.toggle('sticker-btn--active', isActive);
    });

    // Si el icono seleccionado es uno libre no incluido en la barra rápida, mostrar botón temporal
    const existingExtra = list.querySelector('.sticker-btn--extra');
    if (existingExtra) existingExtra.remove();

    if (current && !matchedInDefaults) {
        const extraBtn = document.createElement('button');
        extraBtn.type = 'button';
        extraBtn.className = 'sticker-btn sticker-btn--extra sticker-btn--active';
        extraBtn.textContent = current;
        extraBtn.title = `Icono actual: ${current}`;
        extraBtn.addEventListener('click', () => {
            state.modalSelectedSticker = current;
            highlightSelectedSticker();
            updateLivePreview();
        });
        list.appendChild(extraBtn);
    }

    // Sincronizar input libre
    const customInput = document.getElementById('customEmojiInput');
    if (customInput && customInput.value !== current) {
        customInput.value = current;
    }

    // Sincronizar badge de icono activo
    const badge = document.getElementById('activeStickerBadge');
    if (badge) {
        if (current) {
            badge.style.display = 'inline-flex';
            badge.textContent = `Icono: ${current}`;
        } else {
            badge.style.display = 'none';
        }
    }
}

export function initDayQuickPalette() {
    const container = document.getElementById('dayQuickPalette');
    if (container) {
        container.innerHTML = '';
        COLOR_PALETTE.forEach(hex => {
            const dot = document.createElement('div');
            dot.className = 'day-Quick-dot';
            dot.style.backgroundColor = hex;
            dot.title = hex;
            dot.addEventListener('click', () => {
                document.getElementById('dayUseCustomColor').checked = true;
                document.getElementById('dayCustomBgColor').value = hex;
                document.getElementById('dayColorHexLabel').textContent = hex.toUpperCase();
                updateLivePreview();
            });
            container.appendChild(dot);
        });
    }

    initSecondaryQuickPalette();
    initSecondaryStickers();
}

export function initSecondaryQuickPalette() {
    const container = document.getElementById('daySecondaryQuickPalette');
    if (!container) return;
    container.innerHTML = '';
    COLOR_PALETTE.forEach(hex => {
        const dot = document.createElement('div');
        dot.className = 'day-Quick-dot';
        dot.style.backgroundColor = hex;
        dot.title = hex;
        dot.addEventListener('click', () => {
            const secColor = document.getElementById('daySecondaryBgColor');
            if (secColor) secColor.value = hex;
            const secHex = document.getElementById('daySecondaryColorHexLabel');
            if (secHex) secHex.textContent = hex.toUpperCase();
            updateLivePreview();
        });
        container.appendChild(dot);
    });
}

export function initSecondaryStickers() {
    const list = document.getElementById('secondaryStickerList');
    if (!list) return;
    list.innerHTML = '';
    const quickStickers = ['', '⚠️', '💻', '📝', '🏥', '🎉', '🏋️', '✈️', '⭐', '❤️'];
    quickStickers.forEach(emoji => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sticker-btn sticker-btn--mini';
        btn.textContent = emoji || '—';
        btn.title = emoji ? `Icono ${emoji}` : 'Sin icono';
        btn.addEventListener('click', () => {
            state.modalSelectedSecondarySticker = emoji;
            highlightSelectedSecondarySticker();
            updateLivePreview();
        });
        list.appendChild(btn);
    });
}

export function highlightSelectedSecondarySticker() {
    const current = state.modalSelectedSecondarySticker || '';
    document.querySelectorAll('#secondaryStickerList .sticker-btn').forEach(btn => {
        const btnEmoji = btn.textContent === '—' ? '' : btn.textContent;
        btn.classList.toggle('sticker-btn--active', btnEmoji === current);
    });
}

function syncPresetButtons(size) {
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.classList.toggle('preset-btn--active', Number(btn.dataset.size) === Number(size));
    });
}

function initRepeatWeekButtons(currentDow) {
    state.repeatSelectedDows = [];
    document.querySelectorAll('.weekday-check-btn').forEach(btn => {
        const dow = parseInt(btn.dataset.dow, 10);
        btn.classList.remove('weekday-check-btn--selected', 'weekday-check-btn--current');
        if (dow === currentDow) btn.classList.add('weekday-check-btn--current');
    });
}

function applyRepeatToSelectedWeekDays(baseDateKey, dataToCopy) {
    if (!state.repeatSelectedDows || state.repeatSelectedDows.length === 0) return;
    const [y, m, d] = baseDateKey.split('-').map(Number);
    const baseDate = new Date(y, m - 1, d);
    const baseDow = baseDate.getDay();
    const diffToMonday = (baseDow === 0) ? -6 : 1 - baseDow;
    const mondayDate = new Date(y, m - 1, d + diffToMonday);

    state.repeatSelectedDows.forEach(targetDow => {
        const offsetFromMonday = (targetDow === 0) ? 6 : targetDow - 1;
        const targetDate = new Date(mondayDate.getFullYear(), mondayDate.getMonth(), mondayDate.getDate() + offsetFromMonday);
        const targetKey = formatDateKey(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
        state.daysData[targetKey] = JSON.parse(JSON.stringify(dataToCopy));
    });
}

export function openDayModal(dateKey) {
    state.editingDateKey = dateKey;
    const [y, m, dayNumber] = dateKey.split('-').map(Number);

    const saved = state.daysData[dateKey] || {
        shiftId: 'NONE',
        useCustomColor: false,
        customBgColor: '#ef4444',
        workoutGroup: '',
        creatineTaken: false,
        hours: 0,
        extraHours: 0,
        hourlyRate: state.hourlyRate,
        extraRate: state.extraRate,
        shiftPlus: 0,
        tips: 0,
        alarmEnabled: false,
        startTime: '08:00',
        alarmTime: '06:00',
        customText: '',
        fontSize: 13,
        prioritizeText: true,
        sticker: '',
        hasSecondary: false,
        secondaryText: '',
        secondaryBgColor: '#7c3aed',
        secondarySticker: ''
    };

    const dateObj = new Date(y, m - 1, dayNumber);
    const weekdayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    document.getElementById('modalFullDateTitle').textContent = `${weekdayNames[dateObj.getDay()]}, ${dayNumber} de ${monthNames[m - 1]}`;

    state.modalSelectedShift = state.shifts[saved.shiftId] ? saved.shiftId : 'NONE';
    state.modalSelectedSticker = saved.sticker || '';
    state.modalSelectedSecondarySticker = saved.secondarySticker || '';

    const bgHex = saved.customBgColor || '#ef4444';
    document.getElementById('dayUseCustomColor').checked = Boolean(saved.useCustomColor);
    document.getElementById('dayCustomBgColor').value = bgHex;
    document.getElementById('dayColorHexLabel').textContent = bgHex.toUpperCase();

    // 2ª actividad/examen
    const hasSec = Boolean(saved.hasSecondary || (saved.secondaryText && saved.secondaryText.trim() !== ''));
    const secBg = saved.secondaryBgColor || '#7c3aed';
    const secInput = document.getElementById('daySecondaryText');
    if (secInput) secInput.value = saved.secondaryText || '';

    const secColorInput = document.getElementById('daySecondaryBgColor');
    if (secColorInput) secColorInput.value = secBg;

    const secHexLabel = document.getElementById('daySecondaryColorHexLabel');
    if (secHexLabel) secHexLabel.textContent = secBg.toUpperCase();

    const secBlock = document.getElementById('secondEventBlock');
    const secBtnText = document.getElementById('secondEventBtnText');
    const secBtnIcon = document.getElementById('secondEventBtnIcon');

    const toggleBtn = document.getElementById('btnToggleSecondEvent');
    if (hasSec) {
        if (secBlock) secBlock.style.display = 'block';
        if (secBtnText) secBtnText.textContent = '2ª actividad activada';
        if (secBtnIcon) secBtnIcon.textContent = '✓';
        if (toggleBtn) {
            toggleBtn.classList.add('second-event-toggle-btn--active');
            toggleBtn.style.background = 'linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(5, 150, 105, 0.26))';
            toggleBtn.style.borderColor = '#10b981';
            toggleBtn.style.color = '#6ee7b7';
        }
    } else {
        if (secBlock) secBlock.style.display = 'none';
        if (secBtnText) secBtnText.textContent = 'Añadir 2ª actividad / examen a este día';
        if (secBtnIcon) secBtnIcon.textContent = '➕';
        if (toggleBtn) {
            toggleBtn.classList.remove('second-event-toggle-btn--active');
            toggleBtn.style.background = '';
            toggleBtn.style.borderColor = '';
            toggleBtn.style.color = '';
        }
    }

    // Comprobación de sugerencia inteligente para textos existentes con varias cosas (ej. "Examen Ingles y Examen de VirtualBox")
    checkSmartSplitSuggestion(saved.customText);

    document.getElementById('dayWorkoutGroup').value = saved.workoutGroup || '';
    document.getElementById('dayCreatineTaken').checked = Boolean(saved.creatineTaken);

    document.getElementById('dayHours').value = saved.hours ?? 0;
    document.getElementById('dayExtraHours').value = saved.extraHours ?? 0;
    document.getElementById('dayHourlyRate').value = saved.hourlyRate ?? state.hourlyRate;
    document.getElementById('dayExtraRate').value = saved.extraRate ?? state.extraRate;
    document.getElementById('dayShiftPlus').value = saved.shiftPlus ?? 0;
    document.getElementById('dayTips').value = saved.tips ?? 0;

    document.getElementById('dayAlarmEnabled').checked = Boolean(saved.alarmEnabled);
    document.getElementById('dayStartTime').value = saved.startTime || '08:00';
    document.getElementById('dayAlarmTime').value = saved.alarmTime || '06:00';

    document.getElementById('dayCustomText').value = saved.customText || '';
    const fSize = saved.fontSize || 13;
    document.getElementById('dayFontSize').value = fSize;
    document.getElementById('fontSizeBadge').textContent = `${fSize} px`;
    document.getElementById('dayPrioritizeText').checked = saved.prioritizeText ?? true;

    const isPeriodDay = Boolean(state.cycle?.logs?.[dateKey]?.isPeriod);
    const periodCheck = document.getElementById('dayPeriodRecorded');
    if (periodCheck) periodCheck.checked = isPeriodDay;

    const dayPeriodRow = document.getElementById('dayPeriodRow');
    if (dayPeriodRow) dayPeriodRow.style.display = (state.cycle?.enabled !== false) ? '' : 'none';

    const dayGymSection = document.getElementById('dayGymSection');
    if (dayGymSection) dayGymSection.style.display = (state.gymEnabled !== false) ? '' : 'none';

    syncPresetButtons(fSize);
    renderShiftCardsInModal();
    highlightSelectedSticker();
    highlightSelectedSecondarySticker();
    updateAlarmHintText();
    updateGymSuggestionHint();
    updateLivePreview();
    initRepeatWeekButtons(dateObj.getDay());

    document.getElementById('dayModal').classList.add('modal--open');
}

function closeDayModal() {
    document.getElementById('dayModal').classList.remove('modal--open');
    state.editingDateKey = null;
}

function collectDayModalData() {
    const secBlock = document.getElementById('secondEventBlock');
    const isSecVisible = secBlock ? secBlock.style.display !== 'none' : false;
    const secondaryText = (document.getElementById('daySecondaryText')?.value || '').trim();
    const hasSecondary = isSecVisible && secondaryText.length > 0;
    const secondaryBgColor = document.getElementById('daySecondaryBgColor')?.value || '#7c3aed';
    const secondarySticker = state.modalSelectedSecondarySticker || '';

    return {
        shiftId: state.modalSelectedShift,
        useCustomColor: document.getElementById('dayUseCustomColor').checked || hasSecondary,
        customBgColor: document.getElementById('dayCustomBgColor').value,
        workoutGroup: document.getElementById('dayWorkoutGroup').value,
        creatineTaken: document.getElementById('dayCreatineTaken').checked,
        hours: parseFloat(document.getElementById('dayHours').value) || 0,
        extraHours: parseFloat(document.getElementById('dayExtraHours').value) || 0,
        hourlyRate: parseFloat(document.getElementById('dayHourlyRate').value) || 0,
        extraRate: parseFloat(document.getElementById('dayExtraRate').value) || 0,
        shiftPlus: parseFloat(document.getElementById('dayShiftPlus').value) || 0,
        tips: parseFloat(document.getElementById('dayTips').value) || 0,
        alarmEnabled: document.getElementById('dayAlarmEnabled').checked,
        startTime: document.getElementById('dayStartTime').value,
        alarmTime: document.getElementById('dayAlarmTime').value,
        customText: document.getElementById('dayCustomText').value.trim(),
        fontSize: parseInt(document.getElementById('dayFontSize').value, 10) || 13,
        prioritizeText: document.getElementById('dayPrioritizeText').checked,
        sticker: state.modalSelectedSticker,
        // Propiedades de la 2ª actividad/examen:
        hasSecondary,
        secondaryText,
        secondaryBgColor,
        secondarySticker
    };
}

function updateLivePreview() {
    const previewCell = document.getElementById('cellPreview');
    const dayNum = state.editingDateKey ? parseInt(state.editingDateKey.split('-')[2], 10) : 12;
    const data = collectDayModalData();
    paintCell(previewCell, dayNum, data);

    const shiftPay = (data.hours * data.hourlyRate) + (data.extraHours * data.extraRate) + data.shiftPlus;
    const totalToday = shiftPay + data.tips;
    document.getElementById('modalDayEarnedValue').textContent = data.tips > 0
        ? `${totalToday.toFixed(2)} € (${shiftPay.toFixed(2)}€ + ${data.tips.toFixed(2)}€ bote)`
        : `${totalToday.toFixed(2)} €`;
}

async function triggerIphoneAlarmPrompt(dateKey, data) {
    if (!data.alarmEnabled || !data.alarmTime) return;
    if (state.createdIphoneAlarms.includes(data.alarmTime)) return;

    const [y, m, d] = dateKey.split('-');
    const shiftName = state.shifts[data.shiftId] && state.shifts[data.shiftId].id !== 'NONE'
        ? state.shifts[data.shiftId].name
        : 'Turno';

    const ok = await confirmDialog(`Has activado una alarma a las ${data.alarmTime} (${shiftName} - ${d}/${m}/${y}).\n\n¿Quieres añadirla a la app Reloj de tu iPhone? (Solo se creará una vez para esta hora)`, { title: '⏰ Alarma', confirmText: 'Añadir', cancelText: 'Ahora no' });
    if (!ok) return;

    state.createdIphoneAlarms.push(data.alarmTime);
    saveState();

    const shortcutName = encodeURIComponent('Alarma ShifterPro');
    const alarmTimeParam = encodeURIComponent(data.alarmTime);
    window.location.href = `shortcuts://run-shortcut?name=${shortcutName}&input=text&text=${alarmTimeParam}`;
}

export function changeMonth(delta) {
    state.currentMonth += delta;
    if (state.currentMonth < 0) {
        state.currentMonth = 11;
        state.currentYear--;
    } else if (state.currentMonth > 11) {
        state.currentMonth = 0;
        state.currentYear++;
    }
    triggerRenderAll();

    // Animación fluida de deslizamiento
    const grid = document.getElementById('calendarGrid');
    if (grid) {
        const animClass = delta > 0 ? 'calendar-swipe-left' : 'calendar-swipe-right';
        grid.classList.remove('calendar-swipe-left', 'calendar-swipe-right');
        void grid.offsetWidth; // Forzar reflow
        grid.classList.add(animClass);
        setTimeout(() => grid.classList.remove(animClass), 220);
    }
}

export function initCalendarSwipe() {
    const calendarView = document.getElementById('calendarView');
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    if (!calendarView) return;

    calendarView.addEventListener('touchstart', (e) => {
        if (document.getElementById('dayModal')?.classList.contains('modal--open')) return;
        if (e.touches && e.touches.length === 1) {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            touchStartTime = Date.now();
        }
    }, { passive: true });

    calendarView.addEventListener('touchend', (e) => {
        if (document.getElementById('dayModal')?.classList.contains('modal--open')) return;
        if (!e.changedTouches || e.changedTouches.length === 0) return;

        const touchEndX = e.changedTouches[0].clientX;
        const touchEndY = e.changedTouches[0].clientY;
        const diffX = touchEndX - touchStartX;
        const diffY = touchEndY - touchStartY;
        const elapsed = Date.now() - touchStartTime;

        // Requiere gesto deliberado (< 600ms), > 45px y predominantemente horizontal
        if (elapsed < 600 && Math.abs(diffX) > 45 && Math.abs(diffX) > Math.abs(diffY) * 1.4) {
            if (diffX < 0) {
                // Deslizar izquierda (Swipe Left) -> Siguiente mes
                changeMonth(1);
            } else {
                // Deslizar derecha (Swipe Right) -> Mes anterior
                changeMonth(-1);
            }
        }
    }, { passive: true });
}

export function toggleBatchMode(forceState = null) {
    state.isBatchMode = (forceState !== null) ? forceState : !state.isBatchMode;
    const panel = document.getElementById('batchPanel');
    const toggleBtn = document.getElementById('btnToggleBatchMode');
    const hintEl = document.querySelector('.helper-hint');

    if (state.isBatchMode) {
        if (panel) panel.style.display = 'block';
        if (toggleBtn) {
            toggleBtn.classList.add('btn-batch-mode--active');
            const span = toggleBtn.querySelector('span');
            if (span) span.textContent = 'Finalizar selección';
        }
        if (hintEl) {
            if (!hintEl.dataset.origText) hintEl.dataset.origText = hintEl.textContent;
            hintEl.innerHTML = '👆 <strong>Modo Selección:</strong> Toca las casillas que quieras y usa las acciones de arriba.';
            hintEl.style.color = 'var(--accent)';
        }
        renderBatchShiftButtons();
    } else {
        if (panel) panel.style.display = 'none';
        if (toggleBtn) {
            toggleBtn.classList.remove('btn-batch-mode--active');
            const span = toggleBtn.querySelector('span');
            if (span) span.textContent = 'Seleccionar varios';
        }
        if (hintEl && hintEl.dataset.origText) {
            hintEl.textContent = hintEl.dataset.origText;
            hintEl.style.color = '';
        }
        state.batchSelectedDates = [];
    }
    renderCalendar();
    updateBatchCountUI();
}

function toggleBatchDate(dateKey, cellEl) {
    const idx = state.batchSelectedDates.indexOf(dateKey);
    if (idx >= 0) {
        state.batchSelectedDates.splice(idx, 1);
        if (cellEl) {
            cellEl.classList.remove('day-cell--batch-selected');
            const chk = cellEl.querySelector('.batch-cell-check');
            if (chk) chk.remove();
        }
    } else {
        state.batchSelectedDates.push(dateKey);
        if (cellEl) {
            cellEl.classList.add('day-cell--batch-selected');
            const top = cellEl.querySelector('.day-cell__top');
            if (top && !top.querySelector('.batch-cell-check')) {
                const checkBadge = document.createElement('span');
                checkBadge.className = 'batch-cell-check';
                checkBadge.textContent = '✓';
                top.appendChild(checkBadge);
            }
        }
    }
    updateBatchCountUI();
}

function updateBatchCountUI() {
    const badge = document.getElementById('batchCountBadge');
    if (badge) badge.textContent = state.batchSelectedDates.length;
    const delBtn = document.getElementById('btnBatchDeleteShifts');
    if (delBtn) {
        delBtn.disabled = state.batchSelectedDates.length === 0;
        delBtn.style.opacity = state.batchSelectedDates.length === 0 ? '0.5' : '1';
    }
}

function renderBatchShiftButtons() {
    const container = document.getElementById('batchShiftButtons');
    if (!container) return;
    container.innerHTML = '';

    Object.values(state.shifts).forEach(shift => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'batch-shift-btn';
        if (shift.id !== 'NONE') {
            btn.style.backgroundColor = shift.color;
            btn.style.color = shift.textColor || getContrastText(shift.color);
        } else {
            btn.style.backgroundColor = 'var(--bg-card)';
            btn.style.color = 'var(--text-secondary)';
        }
        btn.innerHTML = `<strong>${escapeHtml(shift.short)}</strong> <span>${shift.id === 'NONE' ? 'Vacío' : escapeHtml(shift.name)}</span>`;
        btn.title = `Asignar ${shift.name} a los días seleccionados`;
        btn.addEventListener('click', () => {
            batchApplyShift(shift.id);
        });
        container.appendChild(btn);
    });
}

function batchApplyShift(shiftId) {
    if (state.batchSelectedDates.length === 0) {
        showToast('Por favor selecciona primero los días en el calendario pulsando sobre las casillas.', 'error');
        return;
    }
    const shift = state.shifts[shiftId] || state.shifts.NONE;
    const count = state.batchSelectedDates.length;

    state.batchSelectedDates.forEach(dateKey => {
        if (shift.id === 'NONE') {
            delete state.daysData[dateKey];
        } else {
            const existing = state.daysData[dateKey] || {};
            state.daysData[dateKey] = {
                shiftId: shift.id,
                useCustomColor: false,
                customBgColor: '#ffe082',
                workoutGroup: existing.workoutGroup || '',
                creatineTaken: existing.creatineTaken || false,
                hours: Number(shift.defaultHours) || 0,
                extraHours: 0,
                hourlyRate: (Number(shift.customRate) > 0) ? Number(shift.customRate) : state.hourlyRate,
                extraRate: state.extraRate,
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
    });

    saveState();
    triggerRenderAll();
    state.batchSelectedDates = [];
    updateBatchCountUI();
    showBatchToast(`✓ Turno "${shift.name}" aplicado a ${count} días`);
}

async function batchDeleteShifts() {
    if (state.batchSelectedDates.length === 0) {
        showToast('Por favor selecciona primero los días en el calendario que quieras borrar.', 'error');
        return;
    }
    const count = state.batchSelectedDates.length;
    if (!await confirmDialog(`¿Vaciar y borrar todos los turnos y notas de los ${count} días seleccionados?`, { danger: true, confirmText: 'Vaciar' })) {
        return;
    }

    state.batchSelectedDates.forEach(dateKey => {
        delete state.daysData[dateKey];
    });

    saveState();
    triggerRenderAll();
    state.batchSelectedDates = [];
    updateBatchCountUI();
    showBatchToast(`🗑️ ${count} días vaciados correctamente`);
}

function batchSelectAllMonth() {
    const totalDays = new Date(state.currentYear, state.currentMonth + 1, 0).getDate();
    state.batchSelectedDates = [];
    for (let day = 1; day <= totalDays; day++) {
        state.batchSelectedDates.push(formatDateKey(state.currentYear, state.currentMonth, day));
    }
    renderCalendar();
    updateBatchCountUI();
}

function batchSelectWorkdays() {
    const totalDays = new Date(state.currentYear, state.currentMonth + 1, 0).getDate();
    state.batchSelectedDates = [];
    for (let day = 1; day <= totalDays; day++) {
        const d = new Date(state.currentYear, state.currentMonth, day).getDay();
        if (d >= 1 && d <= 5) {
            state.batchSelectedDates.push(formatDateKey(state.currentYear, state.currentMonth, day));
        }
    }
    renderCalendar();
    updateBatchCountUI();
}

function batchClearSelection() {
    state.batchSelectedDates = [];
    renderCalendar();
    updateBatchCountUI();
}

function showBatchToast(msg) {
    let toast = document.getElementById('batchToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'batchToast';
        toast.className = 'batch-toast';
        document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('batch-toast--visible');
    setTimeout(() => {
        toast.classList.remove('batch-toast--visible');
    }, 2400);
}

export function checkSmartSplitSuggestion(text) {
    const banner = document.getElementById('smartSplitSuggestion');
    const secBlock = document.getElementById('secondEventBlock');
    const hasSecOpen = secBlock && secBlock.style.display !== 'none';
    if (!banner) return;
    const txt = (text !== undefined ? text : (document.getElementById('dayCustomText')?.value || '')).trim();
    if (!hasSecOpen && txt && (/\s+(?:y|e|\/|\+)\s+|\n+/i.test(txt))) {
        banner.style.display = 'flex';
    } else {
        banner.style.display = 'none';
    }
}

export function toggleSecondEvent() {
    const secBlock = document.getElementById('secondEventBlock');
    const secBtnText = document.getElementById('secondEventBtnText');
    const secBtnIcon = document.getElementById('secondEventBtnIcon');
    const toggleBtn = document.getElementById('btnToggleSecondEvent');
    if (!secBlock) return;

    const isOpen = secBlock.style.display !== 'none' && secBlock.style.display !== '';
    if (isOpen) {
        secBlock.style.display = 'none';
        if (secBtnText) secBtnText.textContent = 'Añadir 2ª actividad / examen a este día';
        if (secBtnIcon) secBtnIcon.textContent = '➕';
        if (toggleBtn) {
            toggleBtn.classList.remove('second-event-toggle-btn--active');
            toggleBtn.style.background = '';
            toggleBtn.style.borderColor = '';
            toggleBtn.style.color = '';
        }
        const secInput = document.getElementById('daySecondaryText');
        if (secInput) secInput.value = '';
        state.modalSelectedSecondarySticker = '';
        highlightSelectedSecondarySticker();
        checkSmartSplitSuggestion();
    } else {
        secBlock.style.display = 'block';
        if (secBtnText) secBtnText.textContent = '2ª actividad activada';
        if (secBtnIcon) secBtnIcon.textContent = '✓';
        if (toggleBtn) {
            toggleBtn.classList.add('second-event-toggle-btn--active');
            toggleBtn.style.background = 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(5, 150, 105, 0.28))';
            toggleBtn.style.borderColor = '#10b981';
            toggleBtn.style.color = '#6ee7b7';
        }
        const customColorCheck = document.getElementById('dayUseCustomColor');
        if (customColorCheck) customColorCheck.checked = true;

        const smartBanner = document.getElementById('smartSplitSuggestion');
        if (smartBanner) smartBanner.style.display = 'none';

        const secInput = document.getElementById('daySecondaryText');
        if (secInput) {
            setTimeout(() => secInput.focus(), 60);
        }
    }
    updateLivePreview();
}

export function removeSecondEvent() {
    const secBlock = document.getElementById('secondEventBlock');
    const secBtnText = document.getElementById('secondEventBtnText');
    const secBtnIcon = document.getElementById('secondEventBtnIcon');
    const toggleBtn = document.getElementById('btnToggleSecondEvent');
    if (secBlock) secBlock.style.display = 'none';
    if (secBtnText) secBtnText.textContent = 'Añadir 2ª actividad / examen a este día';
    if (secBtnIcon) secBtnIcon.textContent = '➕';
    if (toggleBtn) {
        toggleBtn.classList.remove('second-event-toggle-btn--active');
        toggleBtn.style.background = '';
        toggleBtn.style.borderColor = '';
        toggleBtn.style.color = '';
    }
    const secInput = document.getElementById('daySecondaryText');
    if (secInput) secInput.value = '';
    state.modalSelectedSecondarySticker = '';
    highlightSelectedSecondarySticker();
    checkSmartSplitSuggestion();
    updateLivePreview();
}

export function applySmartSplit() {
    const fullText = (document.getElementById('dayCustomText')?.value || '').trim();
    const parts = fullText.split(/\s+(?:y|e|\/|\+)\s+|\n+/i);
    if (parts.length >= 2) {
        document.getElementById('dayCustomText').value = parts[0].trim();
        document.getElementById('daySecondaryText').value = parts.slice(1).join(' / ').trim();
        document.getElementById('dayUseCustomColor').checked = true;
        document.getElementById('dayCustomBgColor').value = '#ef4444';
        document.getElementById('dayColorHexLabel').textContent = '#EF4444';
        document.getElementById('daySecondaryBgColor').value = '#7c3aed';
        document.getElementById('daySecondaryColorHexLabel').textContent = '#7C3AED';

        const secBlock = document.getElementById('secondEventBlock');
        if (secBlock) secBlock.style.display = 'block';
        const secBtnText = document.getElementById('secondEventBtnText');
        const secBtnIcon = document.getElementById('secondEventBtnIcon');
        const toggleBtn = document.getElementById('btnToggleSecondEvent');
        if (secBtnText) secBtnText.textContent = '2ª actividad activada';
        if (secBtnIcon) secBtnIcon.textContent = '✓';
        if (toggleBtn) {
            toggleBtn.classList.add('second-event-toggle-btn--active');
            toggleBtn.style.background = 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(5, 150, 105, 0.28))';
            toggleBtn.style.borderColor = '#10b981';
            toggleBtn.style.color = '#6ee7b7';
        }

        const smartBanner = document.getElementById('smartSplitSuggestion');
        if (smartBanner) smartBanner.style.display = 'none';

        updateLivePreview();
    }
}

if (typeof window !== 'undefined') {
    window.toggleSecondEvent = toggleSecondEvent;
    window.removeSecondEvent = removeSecondEvent;
    window.applySmartSplit = applySmartSplit;
}

export function bindCalendarEvents() {
    initCalendarSwipe();

    // Eventos Modo Selección Múltiple
    const toggleBtn = document.getElementById('btnToggleBatchMode');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => toggleBatchMode());
    }
    const closeBtn = document.getElementById('btnCloseBatchMode');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => toggleBatchMode(false));
    }
    const allBtn = document.getElementById('btnBatchSelectAllMonth');
    if (allBtn) {
        allBtn.addEventListener('click', batchSelectAllMonth);
    }
    const workdaysBtn = document.getElementById('btnBatchSelectWorkdays');
    if (workdaysBtn) {
        workdaysBtn.addEventListener('click', batchSelectWorkdays);
    }
    const clearSelBtn = document.getElementById('btnBatchClearSelection');
    if (clearSelBtn) {
        clearSelBtn.addEventListener('click', batchClearSelection);
    }
    const delShiftsBtn = document.getElementById('btnBatchDeleteShifts');
    if (delShiftsBtn) {
        delShiftsBtn.addEventListener('click', batchDeleteShifts);
    }
    document.querySelectorAll('[data-cal-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.calendarFilter = btn.dataset.calFilter;
            document.querySelectorAll('[data-cal-filter]').forEach(b => b.classList.remove('task-pill-btn--active'));
            btn.classList.add('task-pill-btn--active');
            renderCalendar();
        });
    });

    document.querySelectorAll('.stepper__btn[data-step-target]').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.stepTarget);
            const step = parseFloat(btn.dataset.step);
            input.value = Math.max(0, (parseFloat(input.value) || 0) + step);
            updateLivePreview();
        });
    });

    document.getElementById('dayUseCustomColor').addEventListener('change', updateLivePreview);
    document.getElementById('dayCustomBgColor').addEventListener('input', (e) => {
        document.getElementById('dayUseCustomColor').checked = true;
        document.getElementById('dayColorHexLabel').textContent = e.target.value.toUpperCase();
        updateLivePreview();
    });

    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = btn.dataset.size;
            document.getElementById('dayFontSize').value = s;
            document.getElementById('fontSizeBadge').textContent = `${s} px`;
            syncPresetButtons(s);
            updateLivePreview();
        });
    });

    document.getElementById('dayFontSize').addEventListener('input', (e) => {
        const s = e.target.value;
        document.getElementById('fontSizeBadge').textContent = `${s} px`;
        syncPresetButtons(s);
        updateLivePreview();
    });

    ['dayWorkoutGroup', 'dayCreatineTaken', 'dayHours', 'dayExtraHours', 'dayHourlyRate', 'dayExtraRate', 'dayShiftPlus', 'dayTips', 'dayAlarmEnabled', 'dayStartTime', 'dayAlarmTime', 'dayCustomText', 'dayPrioritizeText', 'daySecondaryText'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                if (id === 'dayCustomText') {
                    checkSmartSplitSuggestion(el.value);
                }
                updateAlarmHintText();
                updateGymSuggestionHint();
                updateLivePreview();
            });
        }
    });

    // Toggle 2ª actividad/examen
    const btnToggleSecond = document.getElementById('btnToggleSecondEvent');
    if (btnToggleSecond) {
        btnToggleSecond.addEventListener('click', (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            toggleSecondEvent();
        });
    }

    // Quitar 2ª actividad
    const btnRemoveSecond = document.getElementById('btnRemoveSecondEvent');
    if (btnRemoveSecond) {
        btnRemoveSecond.addEventListener('click', (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            removeSecondEvent();
        });
    }

    // Separación inteligente de texto (ej. "Examen Ingles y Examen de VirtualBox")
    const btnApplySmartSplit = document.getElementById('btnApplySmartSplit');
    if (btnApplySmartSplit) {
        btnApplySmartSplit.addEventListener('click', (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            applySmartSplit();
        });
    }

    // Listener para color secundario
    const daySecColor = document.getElementById('daySecondaryBgColor');
    if (daySecColor) {
        daySecColor.addEventListener('input', (e) => {
            const hex = e.target.value.toUpperCase();
            const label = document.getElementById('daySecondaryColorHexLabel');
            if (label) label.textContent = hex;
            updateLivePreview();
        });
    }

    document.querySelectorAll('.weekday-check-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.classList.contains('weekday-check-btn--current')) return;
            const dow = parseInt(btn.dataset.dow, 10);
            const idx = state.repeatSelectedDows.indexOf(dow);
            if (idx >= 0) {
                state.repeatSelectedDows.splice(idx, 1);
                btn.classList.remove('weekday-check-btn--selected');
            } else {
                state.repeatSelectedDows.push(dow);
                btn.classList.add('weekday-check-btn--selected');
            }
        });
    });

    function handleSaveDay(e) {
        if (e) e.preventDefault();
        if (!state.editingDateKey) return;

        const savedDateKey = state.editingDateKey;
        const data = collectDayModalData();
        const isEmpty = data.shiftId === 'NONE' && !data.useCustomColor && !data.workoutGroup &&
                        !data.creatineTaken && data.hours === 0 && data.extraHours === 0 &&
                        data.shiftPlus === 0 && data.tips === 0 && !data.alarmEnabled &&
                        !data.customText && !data.sticker && !data.secondaryText && !data.hasSecondary;

        if (isEmpty) {
            delete state.daysData[savedDateKey];
        } else {
            state.daysData[savedDateKey] = data;
            applyRepeatToSelectedWeekDays(savedDateKey, data);
        }

        const periodCheck = document.getElementById('dayPeriodRecorded');
        if (periodCheck) {
            if (!state.cycle.logs) state.cycle.logs = {};
            if (periodCheck.checked) {
                state.cycle.logs[savedDateKey] = {
                    ...(state.cycle.logs[savedDateKey] || {}),
                    isPeriod: true,
                    flow: (state.cycle.logs[savedDateKey]?.flow && state.cycle.logs[savedDateKey]?.flow !== 'none') ? state.cycle.logs[savedDateKey].flow : 'medium'
                };
                if (!state.cycle.lastPeriodDate) state.cycle.lastPeriodDate = savedDateKey;
            } else if (state.cycle.logs[savedDateKey]) {
                state.cycle.logs[savedDateKey].isPeriod = false;
                state.cycle.logs[savedDateKey].flow = 'none';
            }
        }

        saveState();
        triggerRenderAll();
        closeDayModal();

        if (!isEmpty && data.alarmEnabled) {
            setTimeout(() => {
                triggerIphoneAlarmPrompt(savedDateKey, data);
            }, 120);
        }
    }

    document.getElementById('btnCloseDayModal').addEventListener('click', closeDayModal);
    document.getElementById('dayForm').addEventListener('submit', handleSaveDay);
    document.getElementById('btnSaveDay').addEventListener('click', handleSaveDay);
    document.getElementById('btnClearDay').addEventListener('click', () => {
        if (state.editingDateKey) {
            delete state.daysData[state.editingDateKey];
            saveState();
            triggerRenderAll();
            closeDayModal();
        }
    });

    // Eventos del modal Catálogo de Iconos
    const closeEmojiBtn = document.getElementById('btnCloseEmojiCatalog');
    if (closeEmojiBtn) closeEmojiBtn.addEventListener('click', closeEmojiCatalog);

    const closeEmojiBottomBtn = document.getElementById('btnCloseEmojiCatalogBottom');
    if (closeEmojiBottomBtn) closeEmojiBottomBtn.addEventListener('click', closeEmojiCatalog);

    const removeEmojiBtn = document.getElementById('btnRemoveStickerFromCatalog');
    if (removeEmojiBtn) {
        removeEmojiBtn.addEventListener('click', () => {
            state.modalSelectedSticker = '';
            highlightSelectedSticker();
            updateLivePreview();
            closeEmojiCatalog();
        });
    }

    const emojiSearchInput = document.getElementById('emojiSearchInput');
    if (emojiSearchInput) {
        emojiSearchInput.addEventListener('input', (e) => {
            emojiCatalogSearchQuery = e.target.value;
            renderEmojiCatalogGrid();
        });
    }

    document.querySelectorAll('#emojiCategoryTabs .emoji-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            emojiCatalogCategory = btn.dataset.cat;
            syncEmojiCategoryTabs();
            renderEmojiCatalogGrid();
        });
    });
}
