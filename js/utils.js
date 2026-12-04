// Utilidades compartidas: escape de HTML, debounce, hash y diálogos propios de la app.

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

export function debounce(fn, wait = 300) {
    let timer = null;
    let lastArgs = null;
    const debounced = (...args) => {
        lastArgs = args;
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            fn(...lastArgs);
        }, wait);
    };
    debounced.flush = () => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
            fn(...lastArgs);
        }
    };
    debounced.pending = () => timer !== null;
    return debounced;
}

// SHA-256 en hexadecimal (para no guardar el PIN en texto plano)
export async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text));
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin) {
    return 'sha256:' + await sha256Hex('shifterpro-pin:' + pin);
}

// Comprueba un PIN contra el valor guardado (acepta el formato antiguo en texto plano)
export async function verifyPin(pin, stored) {
    if (!stored || pin === null || pin === undefined) return false;
    if (String(stored).startsWith('sha256:')) return (await hashPin(pin)) === stored;
    return String(pin) === String(stored);
}

/* ---------------- Avisos (toasts) ---------------- */

function getToastHost() {
    let host = document.getElementById('toastHost');
    if (!host) {
        host = document.createElement('div');
        host.id = 'toastHost';
        host.className = 'toast-host';
        host.setAttribute('role', 'status');
        host.setAttribute('aria-live', 'polite');
        document.body.appendChild(host);
    }
    return host;
}

export function showToast(message, type = 'info', duration = 3200) {
    const host = getToastHost();
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.textContent = message;
    host.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('toast--visible'));
    setTimeout(() => {
        toast.classList.remove('toast--visible');
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

/* ---------------- Diálogos (confirmar / pedir dato) ---------------- */

function openDialog({ title = '', message = '', input = null, confirmText = 'Aceptar', cancelText = 'Cancelar', danger = false }) {
    return new Promise(resolve => {
        const previouslyFocused = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'app-dialog';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');

        const box = document.createElement('div');
        box.className = 'app-dialog__box';

        if (title) {
            const h = document.createElement('h3');
            h.className = 'app-dialog__title';
            h.textContent = title;
            box.appendChild(h);
            overlay.setAttribute('aria-label', title);
        }

        const p = document.createElement('p');
        p.className = 'app-dialog__message';
        p.textContent = message;
        box.appendChild(p);

        let field = null;
        if (input) {
            field = document.createElement(input.multiline ? 'textarea' : 'input');
            field.className = 'text-input app-dialog__input';
            if (!input.multiline) field.type = input.type || 'text';
            if (input.inputMode) field.inputMode = input.inputMode;
            if (input.maxLength) field.maxLength = input.maxLength;
            if (input.placeholder) field.placeholder = input.placeholder;
            if (input.multiline) field.rows = 4;
            field.value = input.defaultValue ?? '';
            field.setAttribute('aria-label', message || title);
            box.appendChild(field);
        }

        const actions = document.createElement('div');
        actions.className = 'app-dialog__actions';
        let btnCancel = null;
        if (cancelText) {
            btnCancel = document.createElement('button');
            btnCancel.type = 'button';
            btnCancel.className = 'btn btn--outline';
            btnCancel.textContent = cancelText;
            actions.appendChild(btnCancel);
        }
        const btnOk = document.createElement('button');
        btnOk.type = 'button';
        btnOk.className = danger ? 'btn btn--danger' : 'btn btn--primary';
        btnOk.textContent = confirmText;
        actions.appendChild(btnOk);
        box.appendChild(actions);

        overlay.appendChild(box);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('app-dialog--open'));

        const close = (result) => {
            document.removeEventListener('keydown', onKey, true);
            overlay.classList.remove('app-dialog--open');
            setTimeout(() => overlay.remove(), 180);
            if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
            resolve(result);
        };
        const accept = () => close(field ? field.value : true);
        const cancel = () => close(field ? null : false);

        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); cancel(); }
            else if (e.key === 'Enter' && !(field && input.multiline)) { e.preventDefault(); accept(); }
        }

        btnOk.addEventListener('click', accept);
        if (btnCancel) btnCancel.addEventListener('click', cancel);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
        document.addEventListener('keydown', onKey, true);

        setTimeout(() => (field || btnOk).focus(), 30);
    });
}

export function confirmDialog(message, opts = {}) {
    return openDialog({ title: opts.title || 'Confirmar', message, confirmText: opts.confirmText || 'Aceptar', cancelText: opts.cancelText ?? 'Cancelar', danger: !!opts.danger });
}

export function promptDialog(message, opts = {}) {
    return openDialog({
        title: opts.title || '',
        message,
        input: { type: opts.type, inputMode: opts.inputMode, maxLength: opts.maxLength, defaultValue: opts.defaultValue, placeholder: opts.placeholder, multiline: opts.multiline },
        confirmText: opts.confirmText || 'Aceptar',
        cancelText: 'Cancelar'
    });
}
