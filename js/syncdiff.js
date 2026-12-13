// Sincronización por cambios: en vez de sobrescribir todo el documento de la nube,
// se calcula qué ha cambiado localmente (campo a campo, y día a día en el calendario)
// para no pisar lo que se haya editado en otro dispositivo.

// JSON con claves ordenadas, para comparar objetos sin depender del orden
export function stableStringify(value) {
    if (value === undefined) return 'null';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

export function same(a, b) {
    return stableStringify(a ?? null) === stableStringify(b ?? null);
}

export function cloneData(obj) {
    return obj ? JSON.parse(JSON.stringify(obj)) : {};
}

// Devuelve { fields: { clave: valor }, daysSet: { fecha: datos }, daysDel: [fecha] }
export function computeDiff(base, current) {
    const diff = { fields: {}, daysSet: {}, daysDel: [] };
    base = base || {};
    current = current || {};
    const keys = new Set([...Object.keys(base), ...Object.keys(current)]);
    keys.forEach(k => {
        if (k === 'updatedAt') return;
        if (k === 'daysData') {
            const b = base.daysData || {};
            const c = current.daysData || {};
            new Set([...Object.keys(b), ...Object.keys(c)]).forEach(day => {
                if (!(day in c)) diff.daysDel.push(day);
                else if (!same(b[day], c[day])) diff.daysSet[day] = c[day];
            });
        } else if (k in current && !same(base[k], current[k])) {
            diff.fields[k] = current[k];
        }
    });
    return diff;
}

export function isEmptyDiff(diff) {
    return !diff || (Object.keys(diff.fields).length === 0 && Object.keys(diff.daysSet).length === 0 && diff.daysDel.length === 0);
}

// Construye el objeto para Firestore update() con rutas por día
export function buildFirestoreUpdate(diff, deleteSentinel) {
    const update = { ...diff.fields };
    Object.entries(diff.daysSet).forEach(([day, value]) => { update[`daysData.${day}`] = value; });
    diff.daysDel.forEach(day => { update[`daysData.${day}`] = deleteSentinel; });
    return update;
}

// Aplica los cambios locales pendientes encima de los datos remotos
export function applyDiff(remote, diff) {
    const merged = cloneData(remote);
    Object.assign(merged, cloneData(diff.fields));
    merged.daysData = { ...(merged.daysData || {}) };
    Object.entries(diff.daysSet).forEach(([day, value]) => { merged.daysData[day] = cloneData(value); });
    diff.daysDel.forEach(day => { delete merged.daysData[day]; });
    return merged;
}

// Campos que son listas de elementos con id: al unir dos versiones se conservan los de ambas
const ID_LIST_FIELDS = ['notes', 'tasks', 'walletMovements', 'fixedExpenses', 'debts', 'weightLogs'];

function unionById(remoteList, localList) {
    const out = Array.isArray(remoteList) ? cloneData(remoteList) : [];
    const ids = new Set(out.map(item => item && item.id).filter(Boolean));
    (Array.isArray(localList) ? localList : []).forEach(item => {
        if (!item || !item.id) return;
        if (!ids.has(item.id)) {
            out.push(cloneData(item));
            ids.add(item.id);
        }
    });
    return out;
}

// Une los datos de la nube y los del dispositivo sin borrar nada de ninguno de los dos:
// - Días del calendario: se conservan todos; si el mismo día es distinto, gana la nube.
// - Listas con id (notas, tareas, movimientos...): se conservan los elementos de ambos.
// - Resto de ajustes: gana la nube; lo que solo existe en el dispositivo se conserva.
export function mergeUnion(remote, local) {
    remote = remote || {};
    local = local || {};
    const merged = cloneData(local);
    Object.keys(remote).forEach(k => {
        if (k === 'updatedAt') return;
        merged[k] = cloneData(remote[k]);
    });
    delete merged.updatedAt;

    merged.daysData = { ...cloneData(local.daysData || {}), ...cloneData(remote.daysData || {}) };
    ID_LIST_FIELDS.forEach(k => {
        if (Array.isArray(remote[k]) || Array.isArray(local[k])) merged[k] = unionById(remote[k], local[k]);
    });
    merged.customHolidays = { ...cloneData(local.customHolidays || {}), ...cloneData(remote.customHolidays || {}) };
    if (local.cycle || remote.cycle) {
        merged.cycle = { ...cloneData(local.cycle || {}), ...cloneData(remote.cycle || {}) };
        merged.cycle.logs = { ...cloneData(local.cycle?.logs || {}), ...cloneData(remote.cycle?.logs || {}) };
    }
    return merged;
}

// Días del calendario que tenían contenido en "before" y desaparecen o pierden la nota en "after"
export function lostCalendarContent(before, after) {
    const b = (before && before.daysData) || {};
    const a = (after && after.daysData) || {};
    return Object.keys(b).filter(day => {
        const prev = b[day] || {};
        const hasNote = Boolean((prev.customText || '').trim() || (prev.secondaryText || '').trim() || prev.sticker);
        if (!(day in a)) return true;
        return hasNote && !same(
            [prev.customText || '', prev.secondaryText || '', prev.sticker || ''],
            [a[day].customText || '', a[day].secondaryText || '', a[day].sticker || '']
        );
    });
}
