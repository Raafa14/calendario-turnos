// Resumen anual: horas, días trabajados, vacaciones y ganancias de los 12 meses.
import { state } from './state.js';
import { computeYearSummary } from './payroll.js';
import { getPayrollOpts } from './finance.js';
import { escapeHtml } from './utils.js';

const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
let shownYear = new Date().getFullYear();

function euros(n) {
    return `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function renderYearSummary() {
    document.getElementById('yearSummaryYear').textContent = shownYear;
    const { months, totals, vacationUsed } = computeYearSummary(state.daysData, state.shifts, shownYear, getPayrollOpts());
    const totalVacations = Number(state.profile?.vacationDays) || 30;
    const maxMoney = Math.max(1, ...months.map(m => m.realTotal));
    const now = new Date();
    const workedMonths = months.filter(m => m.daysWorked > 0).length;
    const avg = workedMonths ? totals.realTotal / workedMonths : 0;

    const kpis = [
        ['Total ganado', euros(totals.realTotal)],
        ['Media por mes', euros(avg)],
        ['Días trabajados', `${totals.daysWorked}`],
        ['Horas (normales + extra)', `${totals.normalHours} h + ${totals.extraHours} h`],
        ['Vacaciones usadas', `${vacationUsed} / ${totalVacations}`],
        ['Festivos trabajados', `${totals.holidaysWorked}`]
    ];

    const bars = months.map((m, i) => {
        const pct = Math.round((m.realTotal / maxMoney) * 100);
        const isCurrent = shownYear === now.getFullYear() && i === now.getMonth();
        return `<div class="year-bar${isCurrent ? ' year-bar--current' : ''}" title="${MONTHS_SHORT[i]}: ${m.daysWorked} días, ${m.normalHours + m.extraHours} h">
            <span class="year-bar__label">${MONTHS_SHORT[i]}</span>
            <div class="year-bar__track"><div class="year-bar__fill" style="width:${pct}%"></div></div>
            <span class="year-bar__value">${euros(m.realTotal)}</span>
        </div>`;
    }).join('');

    document.getElementById('yearSummaryContent').innerHTML = `
        <div class="year-kpis">
            ${kpis.map(([label, value]) => `<div class="year-kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}
        </div>
        <div class="year-bars" aria-label="Ganancias por mes">${bars}</div>
    `;
}

export function bindYearSummaryEvents() {
    const modal = document.getElementById('yearSummaryModal');
    const open = document.getElementById('btnOpenYearSummary');
    if (!modal || !open) return;
    const close = () => modal.classList.remove('modal--open');

    open.addEventListener('click', () => {
        shownYear = state.currentYear;
        renderYearSummary();
        modal.classList.add('modal--open');
    });
    document.getElementById('btnCloseYearSummary').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.getElementById('btnYearPrev').addEventListener('click', () => { shownYear--; renderYearSummary(); });
    document.getElementById('btnYearNext').addEventListener('click', () => { shownYear++; renderYearSummary(); });
}
