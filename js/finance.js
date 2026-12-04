import { state, saveState, triggerRenderAll, triggerSwitchTab } from './state.js';
import { computeMonthPayroll, computeDayPay, isWorkedDay, getHolidayName, resolveDayRate } from './payroll.js';
import { showToast, confirmDialog, promptDialog, hashPin, verifyPin, escapeHtml } from './utils.js';

export function getPayrollOpts(overrideRate = null, overrideExtraRate = null) {
    const baseRate = (overrideRate !== null && !isNaN(overrideRate)) ? Number(overrideRate) : (Number(state.hourlyRate) || 0);
    const extraRate = (overrideExtraRate !== null && !isNaN(overrideExtraRate)) ? Number(overrideExtraRate) : (Number(state.extraRate) || 0);
    return {
        baseRate,
        extraRate,
        retentionPercent: state.retentionPercent,
        holidayPlus: state.holidayPlus,
        holidayOpts: { showNational: state.showNationalHolidays !== false, customHolidays: state.customHolidays }
    };
}

export function getMonthPayrollSummary(year, month, overrideRate = null, overrideExtraRate = null) {
    return computeMonthPayroll(state.daysData, state.shifts, year, month, getPayrollOpts(overrideRate, overrideExtraRate));
}

export function renderWorkedDaysList(overrideRate = null, overrideExtraRate = null) {
    const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
    const listEl = document.getElementById('workedDaysList');
    const clearBtn = document.getElementById('btnClearWorkedDaysMonth');
    if (!listEl) return;
    listEl.innerHTML = '';

    const baseRate = (overrideRate !== null && !isNaN(overrideRate)) ? Number(overrideRate) : (Number(state.hourlyRate) || 0);
    const extraRate = (overrideExtraRate !== null && !isNaN(overrideExtraRate)) ? Number(overrideExtraRate) : (Number(state.extraRate) || 0);

    let hasDays = false;
    Object.keys(state.daysData).filter(k => k.startsWith(prefix)).sort().forEach(key => {
        const d = state.daysData[key];
        if (!d || !isWorkedDay(d)) return;
        const { hours: h, extraHours: ex, plus, rate: r, pay: dayPay } = computeDayPay(d, state.shifts, baseRate, extraRate);
        const tips = Number(d.tips) || 0;

        hasDays = true;
        const dayNum = parseInt(key.split('-')[2], 10);
        const sName = state.shifts[d.shiftId] ? state.shifts[d.shiftId].name : 'Jornada';
        const holidayName = getHolidayName(key, { showNational: state.showNationalHolidays !== false, customHolidays: state.customHolidays });
        const plusTxt = plus > 0 ? ` (inc. +${plus}€ plus)` : '';
        const rateTxt = r !== baseRate ? ` · ${r}€/h` : '';

        const li = document.createElement('li');
        li.className = 'worked-list__item';
        li.innerHTML = `
            <div class="worked-list__info" data-date="${key}" title="Toca para ver o editar este día en el calendario">
                <span class="worked-list__day-tag">Día ${dayNum}</span>
                <span class="worked-list__shift-name">· <strong>${escapeHtml(sName)}</strong> ${d.customText ? '(' + escapeHtml(d.customText) + ')' : ''}${holidayName ? ` <span class="holiday-tag">🎉 ${escapeHtml(holidayName)}</span>` : ''}</span>
            </div>
            <div class="worked-list__actions">
                <strong class="worked-list__pay">${h + ex}h${rateTxt} → ${dayPay.toFixed(2)} €${plusTxt}${tips > 0 ? ' + ' + tips.toFixed(2) + '€ bote' : ''}</strong>
                <button type="button" class="worked-list__btn-delete" data-date="${key}" data-day="${dayNum}" data-shift="${escapeHtml(sName)}" title="Eliminar este día de la nómina (no trabajado)" aria-label="Eliminar día ${dayNum} de la nómina">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        <line x1="10" y1="11" x2="10" y2="17"></line>
                        <line x1="14" y1="11" x2="14" y2="17"></line>
                    </svg>
                </button>
            </div>
        `;
        listEl.appendChild(li);
    });

    if (!hasDays) {
        listEl.innerHTML = '<li class="worked-list__item" style="color:var(--text-secondary); justify-content:center; border-bottom:none;">Aún no has registrado horas este mes.</li>';
        if (clearBtn) clearBtn.style.display = 'none';
    } else {
        if (clearBtn) clearBtn.style.display = 'inline-block';
    }
}

export async function removeWorkedDay(dateKey) {
    if (!state.daysData[dateKey]) return;
    const parts = dateKey.split('-');
    const dayNum = parseInt(parts[2], 10);
    const d = state.daysData[dateKey];
    const sName = state.shifts[d.shiftId]?.name || 'Jornada';

    if (!await confirmDialog(`¿Eliminar el Día ${dayNum} (${sName}) de la nómina y ganancias?\n\nEste día no se contará como trabajado y se restarán sus horas y sueldo del mes.`)) {
        return;
    }

    d.shiftId = 'NONE';
    d.hours = 0;
    d.extraHours = 0;
    d.shiftPlus = 0;
    d.tips = 0;

    const hasOtherData = Boolean(
        d.workoutGroup ||
        d.creatineTaken ||
        d.customText ||
        d.sticker ||
        d.alarmEnabled ||
        d.useCustomColor
    );

    if (!hasOtherData) {
        delete state.daysData[dateKey];
    }

    saveState();
    triggerRenderAll();
}

export async function clearAllWorkedDaysMonth() {
    const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
    const keys = Object.keys(state.daysData).filter(k => {
        if (!k.startsWith(prefix)) return false;
        const d = state.daysData[k];
        return (Number(d.hours) || 0) > 0 || (Number(d.extraHours) || 0) > 0 || (Number(d.shiftPlus) || 0) > 0 || (Number(d.tips) || 0) > 0;
    });

    if (keys.length === 0) return;

    if (!await confirmDialog(`¿Vaciar las ${keys.length} jornadas trabajadas registradas este mes en la nómina?\n\nSe pondrán a 0 horas y se desmarcarán los turnos trabajados.`)) {
        return;
    }

    keys.forEach(k => {
        const d = state.daysData[k];
        d.shiftId = 'NONE';
        d.hours = 0;
        d.extraHours = 0;
        d.shiftPlus = 0;
        d.tips = 0;

        const hasOtherData = Boolean(
            d.workoutGroup ||
            d.creatineTaken ||
            d.customText ||
            d.sticker ||
            d.alarmEnabled ||
            d.useCustomColor
        );

        if (!hasOtherData) {
            delete state.daysData[k];
        }
    });

    saveState();
    triggerRenderAll();
}

export function renderStats() {
    const rateInput = document.getElementById('hourlyRateInput');
    const exRateInput = document.getElementById('extraRateInput');
    const retInput = document.getElementById('retentionPercentInput');

    if (rateInput && document.activeElement !== rateInput) rateInput.value = state.hourlyRate;
    if (exRateInput && document.activeElement !== exRateInput) exRateInput.value = state.extraRate;
    if (retInput && document.activeElement !== retInput) retInput.value = state.retentionPercent || 0;

    const summary = getMonthPayrollSummary(state.currentYear, state.currentMonth);

    document.getElementById('statDaysWorked').textContent = summary.daysWorked;
    document.getElementById('statNormalHours').textContent = `${summary.normalHours} h`;
    document.getElementById('statExtraHours').textContent = `${summary.extraHours} h`;
    document.getElementById('calcTotalHoursInput').value = summary.normalHours;

    renderWorkedDaysList();
    recalculateEarnings(summary.extraHours, summary.totalPlus, summary.totalTips, false);
}

export function applyRatesToMonth() {
    const rateInput = document.getElementById('hourlyRateInput');
    const exRateInput = document.getElementById('extraRateInput');
    const retInput = document.getElementById('retentionPercentInput');

    const rate = parseFloat(rateInput?.value) || 0;
    const exRate = parseFloat(exRateInput?.value) || 0;
    const retentionPct = parseFloat(retInput?.value) || 0;

    state.hourlyRate = rate;
    state.extraRate = exRate;
    state.retentionPercent = retentionPct;

    // Actualizar todas las jornadas del mes actual en state.daysData
    const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
    let count = 0;
    Object.keys(state.daysData).filter(k => k.startsWith(prefix)).forEach(key => {
        const d = state.daysData[key];
        d.hourlyRate = resolveDayRate(d, state.shifts, rate);
        d.extraRate = exRate;
        count++;
    });

    saveState();
    recalculateEarnings(null, null, null, false);
    renderWorkedDaysList(rate, exRate);

    // Feedback visual en el botón de aplicar
    const btn = document.getElementById('btnApplyRates');
    if (btn) {
        const origHtml = btn.innerHTML;
        btn.style.backgroundColor = '#059669';
        btn.innerHTML = `<span>✓ ¡Tarifas aplicadas (${rate} €/h a ${count} jornadas)!</span>`;
        setTimeout(() => {
            btn.style.backgroundColor = '';
            btn.innerHTML = origHtml;
        }, 1800);
    }
}

export function recalculateEarnings(extraFromMonth = null, plusFromMonth = null, tipsFromMonth = null, shouldSave = true) {
    const normalH = parseFloat(document.getElementById('calcTotalHoursInput').value) || 0;
    const rate = parseFloat(document.getElementById('hourlyRateInput').value) || 0;
    const exRate = parseFloat(document.getElementById('extraRateInput').value) || 0;
    const retentionPct = parseFloat(document.getElementById('retentionPercentInput').value) || 0;

    if (shouldSave) {
        state.hourlyRate = rate;
        state.extraRate = exRate;
        state.retentionPercent = retentionPct;

        // Actualizar las tarifas de las jornadas del mes actual
        const prefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
        Object.keys(state.daysData).filter(k => k.startsWith(prefix)).forEach(key => {
            const d = state.daysData[key];
            d.hourlyRate = resolveDayRate(d, state.shifts, rate);
            d.extraRate = exRate;
        });
        saveState();
    }

    const currentSummary = getMonthPayrollSummary(state.currentYear, state.currentMonth, rate, exRate);
    const extraH = extraFromMonth !== null ? extraFromMonth : currentSummary.extraHours;
    const plus = plusFromMonth !== null ? plusFromMonth : currentSummary.totalPlus;
    const tips = tipsFromMonth !== null ? tipsFromMonth : currentSummary.totalTips;

    const usesDayBreakdown = normalH === currentSummary.normalHours;
    const gross = usesDayBreakdown
        ? currentSummary.grossMoney
        : (normalH * rate) + (extraH * exRate) + plus;

    const net = gross * (1 - (retentionPct / 100));
    const totalReal = net + tips;

    document.getElementById('statGrossMoney').textContent = `${gross.toFixed(2)} €`;
    document.getElementById('statNetMoney').textContent = `${net.toFixed(2)} €`;
    document.getElementById('statMonthTips').textContent = `${tips.toFixed(2)} €`;
    document.getElementById('statTotalMoney').textContent = `${totalReal.toFixed(2)} €`;

    const monthPrefix = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-`;
    const usesShiftRates = usesDayBreakdown && Object.keys(state.daysData).some(k => k.startsWith(monthPrefix) && isWorkedDay(state.daysData[k]) && resolveDayRate(state.daysData[k], state.shifts, rate) !== rate);
    const holidayTxt = currentSummary.holidaysWorked > 0 ? ` (${currentSummary.holidaysWorked} festivo${currentSummary.holidaysWorked > 1 ? 's' : ''})` : '';
    const plusLabel = plus > 0 ? ` + ${plus.toFixed(2)}€ pluses${holidayTxt}` : '';
    document.getElementById('earnedFormulaText').textContent = retentionPct > 0
        ? `Bruto ${gross.toFixed(2)}€ (-${retentionPct}% ret.)${plusLabel}`
        : `${normalH}h base (${usesShiftRates ? 'tarifa según turno' : rate + '€/h'}) + ${extraH}h extra (${exRate}€/h)${plusLabel}`;

    updateGoalAndComparison(totalReal);
    renderWorkedDaysList(rate, exRate);
}

function updateGoalAndComparison(currentEarned) {
    const goal = Number(state.monthlyGoal) || 0;
    const pct = goal > 0 ? Math.min(100, Math.round((currentEarned / goal) * 100)) : 0;
    const remaining = Math.max(0, goal - currentEarned);

    document.getElementById('goalPercentBadge').textContent = `${pct}%`;
    document.getElementById('goalRemainingText').textContent = remaining === 0 && goal > 0
        ? 'Meta superada'
        : `Faltan ${remaining.toFixed(2)} €`;
    document.getElementById('goalProgressBar').style.width = `${pct}%`;

    let prevM = state.currentMonth - 1;
    let prevY = state.currentYear;
    if (prevM < 0) { prevM = 11; prevY--; }

    const prevTotal = getMonthPayrollSummary(prevY, prevM).realTotal;
    const diff = currentEarned - prevTotal;
    const compareEl = document.getElementById('prevMonthComparison');

    if (prevTotal === 0) {
        compareEl.textContent = 'Mes anterior: 0.00 € registrados';
    } else {
        const sign = diff >= 0 ? '+' : '';
        compareEl.innerHTML = `Mes anterior: <strong>${prevTotal.toFixed(2)} €</strong> (${sign}${diff.toFixed(2)} €)`;
    }
}

export function getWalletBalance() {
    let totalIn = 0;
    let totalOut = 0;
    state.walletMovements.forEach(m => {
        if (m.type === 'IN') totalIn += Number(m.amount);
        else totalOut += Number(m.amount);
    });
    return { totalIn, totalOut, balance: totalIn - totalOut };
}

export function addWalletMovement(type, customAmount = null, customConcept = null, customCategory = null) {
    const amountInput = document.getElementById('walletAmountInput');
    const conceptInput = document.getElementById('walletConceptInput');
    const categorySelect = document.getElementById('walletCategorySelect');

    const amount = customAmount !== null ? customAmount : parseFloat(amountInput.value);
    const category = customCategory || categorySelect.value || 'General';

    if (!amount || amount <= 0) {
        showToast('Introduce una cantidad mayor que 0 €.', 'error');
        return;
    }

    const defaultConcept = type === 'IN' ? 'Ingreso en Caja' : `Gasto (${category})`;
    const concept = customConcept || conceptInput.value.trim() || defaultConcept;
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    state.walletMovements.unshift({
        id: 'W_' + Date.now() + Math.random(),
        type,
        amount: Number(amount.toFixed(2)),
        concept,
        category,
        date: dateStr
    });

    if (customAmount === null) {
        amountInput.value = '';
        conceptInput.value = '';
    }
    saveState();
    triggerRenderAll();
}

export function renderWallet() {
    const listEl = document.getElementById('walletMovementsList');
    listEl.innerHTML = '';

    const { totalIn, totalOut, balance } = getWalletBalance();

    state.walletMovements.forEach(item => {
        const li = document.createElement('li');
        li.className = 'worked-list__item';
        const isIn = item.type === 'IN';
        const catBadge = item.category && item.category !== 'General' ? ` · ${escapeHtml(item.category)}` : '';
        li.innerHTML = `
            <div>
                <strong>${escapeHtml(item.concept)}</strong>
                <div style="font-size:0.7rem; color:var(--text-secondary);">${escapeHtml(item.date)}${catBadge}</div>
            </div>
            <div style="display:flex; align-items:center;">
                <span class="${isIn ? 'movement-amount--in' : 'movement-amount--out'}">${isIn ? '+' : '-'}${Number(item.amount).toFixed(2)} €</span>
                <button type="button" class="movement-delete-btn" title="Borrar">&times;</button>
            </div>
        `;
        li.querySelector('.movement-delete-btn').addEventListener('click', () => {
            state.walletMovements = state.walletMovements.filter(m => m.id !== item.id);
            saveState();
            triggerRenderAll();
        });
        listEl.appendChild(li);
    });

    if (state.walletMovements.length === 0) {
        listEl.innerHTML = '<li class="worked-list__item">Aún no hay movimientos en tu caja.</li>';
    }

    document.getElementById('walletCurrentBalance').textContent = `${balance.toFixed(2)} €`;
    document.getElementById('walletTotalIn').textContent = `${totalIn.toFixed(2)} €`;
    document.getElementById('walletTotalOut').textContent = `${totalOut.toFixed(2)} €`;
    renderDebts();
}

export function renderPiggyBank() {
    const goal = Number(state.piggyGoal) || 0;
    const saved = Number(state.piggySaved) || 0;
    const pct = goal > 0 ? Math.min(100, Math.round((saved / goal) * 100)) : 0;

    document.getElementById('piggySavedAmount').textContent = `${saved.toFixed(2)} €`;
    document.getElementById('piggyPercentBadge').textContent = `${pct}%`;
    document.getElementById('piggyProgressBar').style.width = `${pct}%`;
}

export function renderFixedExpenses() {
    const listEl = document.getElementById('fixedExpensesList');
    listEl.innerHTML = '';
    let total = 0;

    state.fixedExpenses.forEach(exp => {
        total += Number(exp.amount) || 0;
        const li = document.createElement('li');
        li.className = 'worked-list__item';
        li.innerHTML = `
            <span>${escapeHtml(exp.name)}</span>
            <div>
                <strong>-${Number(exp.amount).toFixed(2)} €</strong>
                <button type="button" class="movement-delete-btn">&times;</button>
            </div>
        `;
        li.querySelector('button').addEventListener('click', () => {
            state.fixedExpenses = state.fixedExpenses.filter(f => f.id !== exp.id);
            saveState();
            renderFixedExpenses();
        });
        listEl.appendChild(li);
    });

    if (state.fixedExpenses.length === 0) {
        listEl.innerHTML = '<li class="worked-list__item">Sin gastos fijos configurados.</li>';
    }
    document.getElementById('fixedExpensesTotalLabel').textContent = `${total.toFixed(2)} €/mes`;
}

export function renderDebts() {
    const listEl = document.getElementById('debtsList');
    const totalLabel = document.getElementById('debtsTotalLabel');
    const freeBalanceEl = document.getElementById('debtFreeBalanceValue');
    if (!listEl) return;

    listEl.innerHTML = '';
    let totalOwe = 0;
    let totalOwed = 0;

    state.debts.forEach(d => {
        if (d.type === 'OWE') totalOwe += Number(d.amount) || 0;
        else totalOwed += Number(d.amount) || 0;
    });

    const isOweTab = state.debtTab === 'OWE';
    totalLabel.textContent = isOweTab
        ? `Debo: ${totalOwe.toFixed(2)} €`
        : `Me deben: ${totalOwed.toFixed(2)} €`;
    totalLabel.style.color = isOweTab ? 'var(--danger)' : 'var(--accent)';

    const filtered = state.debts.filter(d => d.type === state.debtTab);

    filtered.forEach(item => {
        const li = document.createElement('li');
        li.className = 'worked-list__item';
        const actionLabel = isOweTab ? 'Saldar' : 'Cobrado';
        const amountClass = isOweTab ? 'movement-amount--out' : 'movement-amount--in';

        li.innerHTML = `
            <div>
                <strong>${escapeHtml(item.person)}</strong>${item.concept ? ` · ${escapeHtml(item.concept)}` : ''}
                <div style="font-size:0.68rem; color:var(--text-secondary);">${escapeHtml(item.date)}</div>
            </div>
            <div style="display:flex; align-items:center;">
                <span class="${amountClass}">${Number(item.amount).toFixed(2)} €</span>
                <button type="button" class="debt-settle-btn">${actionLabel}</button>
                <button type="button" class="movement-delete-btn" title="Borrar sin mover caja">&times;</button>
            </div>
        `;

        li.querySelector('.debt-settle-btn').addEventListener('click', async () => {
            const msg = isOweTab
                ? `¿Has pagado ${Number(item.amount).toFixed(2)} € a ${item.person}?\n\nSe descontará de Mi Caja y se borrará la deuda.`
                : `¿Te ha pagado ${item.person} ${Number(item.amount).toFixed(2)} €?\n\nSe sumará a Mi Caja y se borrará de la lista.`;
            if (!await confirmDialog(msg)) return;

            const conceptTxt = isOweTab
                ? `Deuda pagada a ${item.person}${item.concept ? ' (' + item.concept + ')' : ''}`
                : `Deuda cobrada de ${item.person}${item.concept ? ' (' + item.concept + ')' : ''}`;

            state.debts = state.debts.filter(d => d.id !== item.id);
            addWalletMovement(isOweTab ? 'OUT' : 'IN', item.amount, conceptTxt, 'General');
            saveState();
            renderDebts();
        });

        li.querySelector('.movement-delete-btn').addEventListener('click', () => {
            state.debts = state.debts.filter(d => d.id !== item.id);
            saveState();
            renderDebts();
        });

        listEl.appendChild(li);
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `<li class="worked-list__item">${isOweTab ? 'No debes dinero a nadie.' : 'Nadie te debe dinero ahora mismo.'}</li>`;
    }

    const { balance } = getWalletBalance();
    const realFree = balance - totalOwe;
    freeBalanceEl.textContent = `${realFree.toFixed(2)} €`;
    freeBalanceEl.style.color = realFree >= 0 ? 'var(--accent)' : 'var(--danger)';
}

export function updatePinUI() {
    const statusText = document.getElementById('pinStatusText');
    const btnConfig = document.getElementById('btnConfigPin');
    const btnLock = document.getElementById('btnLockNow');
    if (state.statsPin) {
        statusText.textContent = 'Protegido con PIN';
        btnConfig.textContent = 'PIN';
        btnLock.style.display = state.statsUnlocked ? 'inline-block' : 'none';
    } else {
        statusText.textContent = 'Sin PIN';
        btnConfig.textContent = 'Activar PIN';
        btnLock.style.display = 'none';
    }
}

export function bindFinanceEvents() {
    document.getElementById('walletSubTabCaja').addEventListener('click', () => {
        state.walletSubTab = 'CAJA';
        document.getElementById('walletSubTabCaja').classList.add('debt-tab-btn--active');
        document.getElementById('walletSubTabGanancias').classList.remove('debt-tab-btn--active');
        document.getElementById('walletSubPanelCaja').style.display = 'block';
        document.getElementById('walletSubPanelGanancias').style.display = 'none';
    });

    document.getElementById('walletSubTabGanancias').addEventListener('click', () => {
        state.walletSubTab = 'GANANCIAS';
        document.getElementById('walletSubTabGanancias').classList.add('debt-tab-btn--active');
        document.getElementById('walletSubTabCaja').classList.remove('debt-tab-btn--active');
        document.getElementById('walletSubPanelGanancias').style.display = 'block';
        document.getElementById('walletSubPanelCaja').style.display = 'none';
    });

    ['calcTotalHoursInput', 'hourlyRateInput', 'extraRateInput', 'retentionPercentInput'].forEach(id => {
        document.getElementById(id).addEventListener('input', () => recalculateEarnings());
    });

    const btnApplyRates = document.getElementById('btnApplyRates');
    if (btnApplyRates) {
        btnApplyRates.addEventListener('click', applyRatesToMonth);
    }

    const workedDaysList = document.getElementById('workedDaysList');
    if (workedDaysList) {
        workedDaysList.addEventListener('click', (e) => {
            const deleteBtn = e.target.closest('.worked-list__btn-delete');
            if (deleteBtn) {
                e.stopPropagation();
                const dateKey = deleteBtn.dataset.date;
                if (dateKey) removeWorkedDay(dateKey);
                return;
            }

            const infoEl = e.target.closest('.worked-list__info');
            if (infoEl) {
                const dateKey = infoEl.dataset.date;
                if (dateKey && typeof window.openDayModal === 'function') {
                    window.openDayModal(dateKey);
                }
            }
        });
    }

    const btnClearWorkedDaysMonth = document.getElementById('btnClearWorkedDaysMonth');
    if (btnClearWorkedDaysMonth) {
        btnClearWorkedDaysMonth.addEventListener('click', clearAllWorkedDaysMonth);
    }

    document.getElementById('monthlyGoalInput').addEventListener('input', (e) => {
        state.monthlyGoal = parseFloat(e.target.value) || 0;
        saveState();
        recalculateEarnings();
    });

    document.getElementById('btnConfigPin').addEventListener('click', async () => {
        const pinOpts = { type: 'password', inputMode: 'numeric', maxLength: 8 };
        if (state.statsPin) {
            const cur = await promptDialog('PIN actual:', { ...pinOpts, title: 'Cambiar PIN' });
            if (cur === null) return;
            if (!await verifyPin(cur.trim(), state.statsPin)) return showToast('PIN incorrecto.', 'error');
            const next = await promptDialog('Nuevo PIN de 4 a 8 dígitos (déjalo vacío para quitarlo):', { ...pinOpts, title: 'Cambiar PIN' });
            if (next === null) return;
            const clean = next.trim();
            if (clean && !/^\d{4,8}$/.test(clean)) return showToast('El PIN debe tener entre 4 y 8 números.', 'error');
            state.statsPin = clean ? await hashPin(clean) : null;
            state.statsUnlocked = Boolean(state.statsPin);
            showToast(clean ? 'PIN actualizado.' : 'PIN eliminado.', 'success');
        } else {
            const p = await promptDialog('Crea un PIN de 4 a 8 números:', { ...pinOpts, title: 'Proteger Finanzas' });
            if (p === null) return;
            const clean = p.trim();
            if (!/^\d{4,8}$/.test(clean)) return showToast('El PIN debe tener entre 4 y 8 números.', 'error');
            state.statsPin = await hashPin(clean);
            state.statsUnlocked = true;
            showToast('PIN creado.', 'success');
        }
        saveState();
        updatePinUI();
    });

    document.getElementById('btnLockNow').addEventListener('click', () => {
        state.statsUnlocked = false;
        updatePinUI();
        triggerSwitchTab('calendarView');
    });

    document.getElementById('btnWalletAdd').addEventListener('click', () => addWalletMovement('IN'));
    document.getElementById('btnWalletWithdraw').addEventListener('click', () => addWalletMovement('OUT'));

    document.getElementById('btnSyncMonthToWallet').addEventListener('click', () => {
        const summary = getMonthPayrollSummary(state.currentYear, state.currentMonth);
        if (summary.realTotal <= 0) return showToast('No hay ganancias acumuladas este mes.', 'error');
        const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        addWalletMovement('IN', summary.realTotal, `Nómina + Bote (${months[state.currentMonth]})`, 'General');
    });

    document.getElementById('btnClearWallet').addEventListener('click', async () => {
        if (!await confirmDialog('¿Vaciar el historial de Mi Caja?', { danger: true, confirmText: 'Vaciar' })) return;
        state.walletMovements = [];
        saveState();
        triggerRenderAll();
    });

    document.getElementById('piggyTitleInput').addEventListener('input', (e) => {
        state.piggyTitle = e.target.value;
        saveState();
    });

    document.getElementById('piggyGoalInput').addEventListener('input', (e) => {
        state.piggyGoal = parseFloat(e.target.value) || 0;
        saveState();
        renderPiggyBank();
    });

    document.getElementById('btnPiggyDeposit').addEventListener('click', () => {
        const input = document.getElementById('piggyTransferInput');
        const amt = parseFloat(input.value);
        if (!amt || amt <= 0) return showToast('Introduce una cantidad para meter en la hucha.', 'error');
        state.piggySaved += amt;
        addWalletMovement('OUT', amt, `Apartado a Hucha: ${state.piggyTitle}`, 'General');
        input.value = '';
        saveState();
        renderPiggyBank();
    });

    document.getElementById('btnPiggyWithdraw').addEventListener('click', () => {
        const input = document.getElementById('piggyTransferInput');
        const amt = parseFloat(input.value);
        if (!amt || amt <= 0 || amt > state.piggySaved) return showToast('Cantidad no válida.', 'error');
        state.piggySaved -= amt;
        addWalletMovement('IN', amt, `Retirado de Hucha: ${state.piggyTitle}`, 'General');
        input.value = '';
        saveState();
        renderPiggyBank();
    });

    document.getElementById('btnAddFixedExpense').addEventListener('click', () => {
        const nameEl = document.getElementById('fixedExpenseName');
        const amtEl = document.getElementById('fixedExpenseAmount');
        const name = nameEl.value.trim();
        const amount = parseFloat(amtEl.value);
        if (!name || !amount || amount <= 0) return showToast('Escribe un nombre y cantidad.', 'error');
        state.fixedExpenses.push({ id: 'F_' + Date.now(), name, amount });
        nameEl.value = '';
        amtEl.value = '';
        saveState();
        renderFixedExpenses();
    });

    document.getElementById('btnApplyFixedExpenses').addEventListener('click', async () => {
        if (state.fixedExpenses.length === 0) return showToast('Añade primero algún gasto fijo.', 'error');
        if (!await confirmDialog('¿Descontar todos los gastos fijos de tu saldo ahora?')) return;
        state.fixedExpenses.forEach(exp => {
            const cat = exp.name.toLowerCase().includes('gym') ? 'Gym / Suplementos' : 'General';
            addWalletMovement('OUT', exp.amount, `Gasto fijo: ${exp.name}`, cat);
        });
    });

    document.getElementById('debtTabOwe').addEventListener('click', () => {
        state.debtTab = 'OWE';
        document.getElementById('debtTabOwe').classList.add('debt-tab-btn--active');
        document.getElementById('debtTabOwed').classList.remove('debt-tab-btn--active');
        renderDebts();
    });

    document.getElementById('debtTabOwed').addEventListener('click', () => {
        state.debtTab = 'OWED';
        document.getElementById('debtTabOwed').classList.add('debt-tab-btn--active');
        document.getElementById('debtTabOwe').classList.remove('debt-tab-btn--active');
        renderDebts();
    });

    document.getElementById('btnAddDebt').addEventListener('click', () => {
        const personEl = document.getElementById('debtPersonInput');
        const conceptEl = document.getElementById('debtConceptInput');
        const amountEl = document.getElementById('debtAmountInput');

        const person = personEl.value.trim();
        const concept = conceptEl.value.trim();
        const amount = parseFloat(amountEl.value);

        if (!person || !amount || amount <= 0) {
            showToast('Escribe el nombre de la persona y una cantidad mayor que 0 €.', 'error');
            return;
        }

        const now = new Date();
        const dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

        state.debts.unshift({
            id: 'D_' + Date.now(),
            type: state.debtTab,
            person,
            concept,
            amount: Number(amount.toFixed(2)),
            date: dateStr
        });

        personEl.value = '';
        conceptEl.value = '';
        amountEl.value = '';
        saveState();
        renderDebts();
    });
}