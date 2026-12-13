import {
    state,
    STORAGE_KEY,
    getSerializableState,
    applyParsedState,
    saveState,
    applyTheme,
    formatNowTime,
    registerCloudSaveHook,
    triggerRenderAll
} from './state.js';
import { showToast, confirmDialog, debounce } from './utils.js';
import { computeDiff, isEmptyDiff, buildFirestoreUpdate, applyDiff, cloneData, same, mergeUnion, lostCalendarContent } from './syncdiff.js';
import { saveAutoBackup } from './backups.js';

const firebaseConfig = {
    apiKey: "AIzaSyD0scKnFJXER77flW5DURxxU4OyDW6o8uE",
    authDomain: "shifterpro-rafa.firebaseapp.com",
    projectId: "shifterpro-rafa",
    storageBucket: "shifterpro-rafa.firebasestorage.app",
    messagingSenderId: "1041726135541",
    appId: "1:1041726135541:web:c0f72d48154d8f7729f9bc",
    measurementId: "G-T9EWNNY049"
};

let fbAuth = null;
let fbDb = null;
let currentUser = null;
let unsubscribeSnapshot = null;
let isApplyingRemoteSnapshot = false;
let pendingRegAvatarDataUrl = '';
const SYNC_BASE_KEY = 'shifterpro_sync_base';

if (typeof window.firebase !== 'undefined') {
    window.firebase.initializeApp(firebaseConfig);
    fbAuth = window.firebase.auth();
    fbDb = window.firebase.firestore();
    fbDb.enablePersistence({ synchronizeTabs: true }).catch(() => {});
}

// Comprime la imagen de perfil a 180x180 JPEG (~12 KB) para sincronizarla en Firestore
function compressAvatarFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const size = 180;
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');

                const minSide = Math.min(img.width, img.height);
                const sx = (img.width - minSide) / 2;
                const sy = (img.height - minSide) / 2;
                ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
                resolve(canvas.toDataURL('image/jpeg', 0.8));
            };
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function pulseCloudDot() {
    const dot = document.getElementById('cloudStatusDot');
    if (!dot) return;
    dot.classList.add('cloud-dot--syncing');
    setTimeout(() => dot.classList.remove('cloud-dot--syncing'), 450);
}

function openAuthScreen(subViewName) {
    document.getElementById('authFullScreen').style.display = 'flex';
    document.getElementById('registerOnlyView').style.display = subViewName === 'REGISTER' ? 'block' : 'none';
    document.getElementById('loginOnlyView').style.display = subViewName === 'LOGIN' ? 'block' : 'none';
    document.getElementById('authVerifyView').style.display = subViewName === 'VERIFY' ? 'block' : 'none';
    document.getElementById('authProfileView').style.display = subViewName === 'PROFILE' ? 'block' : 'none';

    // El botón de volver solo se muestra si el usuario ya está autenticado y está viendo su perfil
    const closeBtn = document.getElementById('btnCloseAuthScreen');
    if (closeBtn) {
        closeBtn.style.display = (currentUser && currentUser.emailVerified && subViewName === 'PROFILE') ? 'inline-flex' : 'none';
    }
}

function closeAuthScreen() {
    if (!currentUser || !currentUser.emailVerified) {
        openAuthScreen('LOGIN');
        return;
    }
    document.getElementById('authFullScreen').style.display = 'none';
}

export function updateProfileUI() {
    const btn = document.getElementById('btnAuthAccount');
    const avatarImg = document.getElementById('headerUserAvatar');
    const userIcon = document.getElementById('headerUserIcon');
    const label = document.getElementById('headerAuthLabel');

    if (currentUser && currentUser.emailVerified) {
        btn.classList.add('header-auth-btn--logged');
        const displayName = state.profile.name.trim() || currentUser.email.split('@')[0];
        label.textContent = displayName;

        if (state.profile.avatar) {
            avatarImg.src = state.profile.avatar;
            avatarImg.style.display = 'block';
            userIcon.style.display = 'none';
        } else {
            avatarImg.style.display = 'none';
            userIcon.style.display = 'block';
        }

        // Rellenar también pantalla de perfil
        document.getElementById('profileEmailDisplay').textContent = currentUser.email;
        document.getElementById('profileNameInput').value = state.profile.name || '';
        document.getElementById('profileRoleInput').value = state.profile.role || '';
        document.getElementById('profileCompanyInput').value = state.profile.company || '';
        document.getElementById('profileBioInput').value = state.profile.bio || '';
        document.getElementById('profileVacationDaysInput').value = state.profile.vacationDays ?? 30;

        const profImg = document.getElementById('profileAvatarImg');
        const profInit = document.getElementById('profileAvatarInitials');
        if (state.profile.avatar) {
            profImg.src = state.profile.avatar;
            profImg.style.display = 'block';
            profInit.style.display = 'none';
        } else {
            profImg.style.display = 'none';
            profInit.style.display = 'block';
            profInit.textContent = displayName.charAt(0).toUpperCase();
        }
    } else {
        btn.classList.remove('header-auth-btn--logged');
        avatarImg.style.display = 'none';
        userIcon.style.display = 'block';
        label.textContent = 'Registrarse';
    }
}

function hasLocalUserData() {
    return Object.keys(state.daysData).length > 0 ||
           state.walletMovements.length > 0 ||
           state.tasks.length > 0 ||
           state.notes.length > 0 ||
           state.weightLogs.length > 0 ||
           state.fixedExpenses.length > 0 ||
           state.debts.length > 0;
}

let lastSynced = null;          // Últimos datos que sabemos que coinciden con la nube
let pushInFlight = null;

function setLastSynced(value) {
    lastSynced = value;
    try {
        if (value) localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(value));
        else localStorage.removeItem(SYNC_BASE_KEY);
    } catch (e) { /* almacenamiento lleno: no es crítico */ }
}

function stripMeta(data) {
    const copy = cloneData(data);
    delete copy.updatedAt;
    return copy;
}

function setSyncLabel(text) {
    const syncLabel = document.getElementById('lastSyncTimeLabel');
    if (syncLabel) syncLabel.textContent = text;
}

function persistLocal() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getSerializableState()));
}

function applyRemoteData(data) {
    // Si lo que llega va a quitar días o notas que hay en este dispositivo, se guarda antes una copia
    const before = getSerializableState();
    if (lostCalendarContent(before, data).length > 0) {
        saveAutoBackup('Antes de aplicar cambios de la nube', cloneData(before));
    }
    isApplyingRemoteSnapshot = true;
    try {
        applyParsedState(data);
        persistLocal();
        applyTheme();
        updateProfileUI();
        triggerRenderAll();
    } finally {
        isApplyingRemoteSnapshot = false;
    }
}

async function flushPushToCloud() {
    if (!fbDb || !currentUser || !currentUser.emailVerified || !lastSynced) return;
    if (pushInFlight) {
        await pushInFlight;
    }
    const diff = computeDiff(lastSynced, getSerializableState());
    if (isEmptyDiff(diff)) return;

    const docRef = fbDb.collection('users').doc(currentUser.uid);
    const previous = lastSynced;
    setLastSynced(applyDiff(lastSynced, diff));
    pulseCloudDot();

    const update = buildFirestoreUpdate(diff, window.firebase.firestore.FieldValue.delete());
    update.updatedAt = Date.now();

    pushInFlight = docRef.update(update)
        .catch(err => {
            if (err && err.code === 'not-found') {
                return docRef.set({ ...getSerializableState(), updatedAt: Date.now() });
            }
            throw err;
        })
        .then(() => setSyncLabel(`Sincronizado automáticamente · ${formatNowTime()}`))
        .catch(err => {
            console.error('Error sincronizando con la nube:', err);
            setLastSynced(previous); // se reintentará en el próximo guardado
            setSyncLabel('Sin sincronizar: se reintentará al volver a guardar');
        })
        .finally(() => { pushInFlight = null; });
    await pushInFlight;
}

// Agrupa los guardados: como mucho una escritura en la nube cada 1,2 s
const schedulePush = debounce(() => { flushPushToCloud(); }, 1200);

function pushToCloud() {
    if (!fbDb || !currentUser || !currentUser.emailVerified || isApplyingRemoteSnapshot) return;
    schedulePush();
}

// Si se cierra o se oculta la app, sube enseguida lo pendiente
function flushOnHide() {
    if (schedulePush.pending()) schedulePush.flush();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnHide(); });
window.addEventListener('pagehide', flushOnHide);

// Evita que el mismo inicio de sesión se procese dos veces a la vez
// (el formulario y onAuthStateChanged llaman ambos aquí).
let sessionInProgress = null;

function handleVerifiedUserSession(user) {
    if (sessionInProgress && sessionInProgress.uid === user.uid) return sessionInProgress.promise;
    const promise = runVerifiedUserSession(user).finally(() => {
        if (sessionInProgress && sessionInProgress.promise === promise) sessionInProgress = null;
    });
    sessionInProgress = { uid: user.uid, promise };
    return promise;
}

// Decide cómo juntar lo que hay en la nube con lo que hay en este dispositivo
function reconcileWithCloud(remote, local, sameUserAsBefore) {
    let cachedBase = null;
    if (sameUserAsBefore) {
        try { cachedBase = JSON.parse(localStorage.getItem(SYNC_BASE_KEY) || 'null'); } catch (e) { /* ignorar */ }
    }
    if (cachedBase) {
        // Mismo usuario y sabemos qué se sincronizó la última vez: se aplican solo los cambios hechos aquí
        return applyDiff(remote, computeDiff(cachedBase, local));
    }
    if (hasLocalUserData()) {
        // Primera vez en este dispositivo (o sin referencia): se unen ambos sin borrar nada
        return mergeUnion(remote, local);
    }
    return remote;
}

async function runVerifiedUserSession(user) {
    lastSynced = null; // nunca reutilizar la referencia de otra sesión o de otro usuario
    const dot = document.getElementById('cloudStatusDot');
    currentUser = user;
    dot.classList.remove('cloud-dot--pending');
    dot.classList.add('cloud-dot--online');
    updateProfileUI();

    const userDocRef = fbDb.collection('users').doc(user.uid);
    const alreadyLinkedUid = localStorage.getItem('shifterpro_synced_uid');

    try {
        const snap = await userDocRef.get({ source: 'server' });
        const local = cloneData(getSerializableState());
        if (!snap.exists) {
            await userDocRef.set({ ...local, updatedAt: Date.now() });
            setLastSynced(local);
        } else {
            const remote = stripMeta(snap.data());
            // Copias de seguridad de ambos lados antes de tocar nada
            saveAutoBackup('Datos de la nube al iniciar sesión', cloneData(remote));
            saveAutoBackup('Datos del dispositivo al iniciar sesión', local);

            const result = reconcileWithCloud(remote, local, alreadyLinkedUid === user.uid);
            setLastSynced(remote);
            applyRemoteData(result);
            if (!isEmptyDiff(computeDiff(remote, getSerializableState()))) schedulePush();
        }

        localStorage.setItem('shifterpro_synced_uid', user.uid);
        if (isGoogleUser(user)) fillProfileFromGoogle(user);
        setSyncLabel(`Sincronizado automáticamente · ${formatNowTime()}`);
    } catch (err) {
        console.error('Error en sincronización inicial:', err);
        // Sin conexión: no se sube nada hasta poder comparar con la nube.
        // La sincronización se completará con la primera respuesta del servidor (onSnapshot).
    }

    if (unsubscribeSnapshot) unsubscribeSnapshot();
    unsubscribeSnapshot = userDocRef.onSnapshot({ includeMetadataChanges: true }, (doc) => {
        // Solo datos confirmados por el servidor: la copia en caché puede estar desfasada
        if (!doc.exists || doc.metadata.hasPendingWrites || doc.metadata.fromCache) return;
        const remote = stripMeta(doc.data());
        if (lastSynced && same(remote, lastSynced)) return; // eco de nuestro propio guardado

        let result;
        if (lastSynced) {
            // Cambios de otro dispositivo: se aplican y se conservan los cambios locales pendientes
            result = applyDiff(remote, computeDiff(lastSynced, getSerializableState()));
        } else {
            // La sincronización inicial falló (sin conexión): se hace ahora, sin borrar nada
            const local = cloneData(getSerializableState());
            saveAutoBackup('Datos de la nube al reconectar', cloneData(remote));
            saveAutoBackup('Datos del dispositivo al reconectar', local);
            result = reconcileWithCloud(remote, local, localStorage.getItem('shifterpro_synced_uid') === user.uid);
            localStorage.setItem('shifterpro_synced_uid', user.uid);
        }
        setLastSynced(remote);
        applyRemoteData(result);
        if (!isEmptyDiff(computeDiff(remote, getSerializableState()))) schedulePush();
        pulseCloudDot();
        setSyncLabel(`Actualizado desde otro dispositivo · ${formatNowTime()}`);
    });
}

function getSpanishAuthError(code) {
    switch (code) {
        case 'auth/invalid-email': return 'El formato del correo electrónico no es válido.';
        case 'auth/user-not-found':
        case 'auth/wrong-password':
        case 'auth/invalid-credential': return 'Correo o contraseña incorrectos.';
        case 'auth/email-already-in-use': return 'Este correo ya tiene una cuenta creada. Pulsa "Iniciar sesión aquí".';
        case 'auth/weak-password': return 'La contraseña debe tener al menos 6 caracteres.';
        case 'auth/too-many-requests': return 'Demasiados intentos seguidos. Espera un minuto e inténtalo de nuevo.';
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request': return 'Has cerrado la ventana de Google antes de terminar.';
        case 'auth/popup-blocked': return 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes e inténtalo de nuevo.';
        case 'auth/account-exists-with-different-credential': return 'Ya existe una cuenta con este correo. Entra con tu correo y contraseña.';
        case 'auth/unauthorized-domain': return 'Este dominio no está autorizado para entrar con Google. Añádelo en Firebase → Authentication → Settings → Authorized domains.';
        case 'auth/operation-not-allowed': return 'El inicio de sesión con Google no está activado en Firebase.';
        case 'auth/network-request-failed': return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
        default: return 'No se pudo completar la operación (' + code + ').';
    }
}

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 días (1 semana)
const SESSION_TIME_KEY = 'shifterpro_login_timestamp';

export function isSessionValid() {
    const loginTime = parseInt(localStorage.getItem(SESSION_TIME_KEY) || '0', 10);
    if (!loginTime) return false;
    return (Date.now() - loginTime) < SESSION_DURATION_MS;
}

export function updateSessionTimestamp() {
    localStorage.setItem(SESSION_TIME_KEY, String(Date.now()));
}

export function clearSessionTimestamp() {
    localStorage.removeItem(SESSION_TIME_KEY);
}

// Rellena nombre y foto con los datos de Google si el perfil todavía está vacío
function fillProfileFromGoogle(user) {
    if (!user) return;
    let changed = false;
    if (!state.profile.name.trim() && user.displayName) {
        state.profile.name = user.displayName;
        changed = true;
    }
    if (!state.profile.avatar && user.photoURL) {
        state.profile.avatar = user.photoURL;
        changed = true;
    }
    if (changed) {
        saveState();
        updateProfileUI();
    }
}

function isGoogleUser(user) {
    return !!user && (user.providerData || []).some(p => p && p.providerId === 'google.com');
}

async function signInWithGoogle(ctx, button) {
    const errBox = document.getElementById(`${ctx}GoogleErrorMsg`);
    if (errBox) errBox.style.display = 'none';
    if (!fbAuth) return showToast('Error cargando el servicio de cuentas.', 'error');

    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const label = button.querySelector('.btn-google__label');
    const originalText = label ? label.textContent : '';
    button.disabled = true;
    if (label) label.textContent = 'Conectando con Google...';

    try {
        updateSessionTimestamp();
        const cred = await fbAuth.signInWithPopup(provider);
        fillProfileFromGoogle(cred.user);
        // onAuthStateChanged se encarga de cerrar la pantalla y sincronizar
    } catch (err) {
        if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
            // Sin ventanas emergentes (p. ej. app instalada): se usa redirección a Google
            try {
                await fbAuth.signInWithRedirect(provider);
                return;
            } catch (redirectErr) {
                err = redirectErr;
            }
        }
        if (!fbAuth.currentUser) clearSessionTimestamp();
        if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) return;
        console.error('Error entrando con Google:', err);
        if (errBox) {
            errBox.textContent = getSpanishAuthError(err && err.code);
            errBox.style.display = 'block';
        }
    } finally {
        button.disabled = false;
        if (label) label.textContent = originalText;
    }
}

export function initCloudSync() {
    registerCloudSaveHook(pushToCloud);
    updateProfileUI();
    if (!fbAuth || !fbDb) return;

    try {
        fbAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
    } catch (e) {
        console.warn('Persistencia de autenticación:', e);
    }

    // Vuelta de la redirección a Google (cuando no se pudo usar ventana emergente)
    fbAuth.getRedirectResult()
        .then((result) => {
            if (result && result.user) fillProfileFromGoogle(result.user);
        })
        .catch((err) => {
            console.error('Error al volver de Google:', err);
            const errBox = document.getElementById('loginGoogleErrorMsg');
            if (errBox) {
                errBox.textContent = getSpanishAuthError(err && err.code);
                errBox.style.display = 'block';
            }
        });

    // Si no hay sesión válida registrada en la última semana, pedir login obligatorio
    if (!isSessionValid()) {
        openAuthScreen('LOGIN');
    }

    fbAuth.onAuthStateChanged(async (user) => {
        const dot = document.getElementById('cloudStatusDot');

        if (unsubscribeSnapshot) {
            unsubscribeSnapshot();
            unsubscribeSnapshot = null;
        }

        if (!user) {
            currentUser = null;
            clearSessionTimestamp();
            dot.classList.remove('cloud-dot--online', 'cloud-dot--pending');
            updateProfileUI();
            openAuthScreen('LOGIN');
            return;
        }

        // Comprobar si la sesión de 1 semana ha caducado
        if (!isSessionValid() && localStorage.getItem(SESSION_TIME_KEY)) {
            console.log('Sesión caducada tras 1 semana. Solicitando nuevo inicio de sesión.');
            await fbAuth.signOut();
            currentUser = null;
            clearSessionTimestamp();
            dot.classList.remove('cloud-dot--online', 'cloud-dot--pending');
            updateProfileUI();
            openAuthScreen('LOGIN');
            return;
        }

        currentUser = user;
        if (!localStorage.getItem(SESSION_TIME_KEY)) {
            updateSessionTimestamp();
        }

        try {
            await user.reload();
        } catch (e) {
            console.warn('No se pudo recargar estado de usuario:', e);
        }

        if (!user.emailVerified) {
            currentUser = null;
            dot.classList.remove('cloud-dot--online');
            dot.classList.add('cloud-dot--pending');
            updateProfileUI();
            document.getElementById('verifyTargetEmail').textContent = user.email;
            document.getElementById('verifyStatusMsg').style.display = 'none';
            openAuthScreen('VERIFY');
            return;
        }

        // Sesión válida y vigente durante 1 semana: acceder a la aplicación directamente
        document.getElementById('authFullScreen').style.display = 'none';
        await handleVerifiedUserSession(user);
    });
}

export function bindCloudEvents() {
    // Botón superior derecho: abre pantalla exclusiva de Registro (o Perfil si ya inició sesión)
    document.getElementById('btnAuthAccount').addEventListener('click', () => {
        document.getElementById('regErrorMsg').style.display = 'none';
        document.getElementById('loginErrorMsg').style.display = 'none';
        document.getElementById('verifyStatusMsg').style.display = 'none';
        document.querySelectorAll('[id$="GoogleErrorMsg"]').forEach(el => { el.style.display = 'none'; });

        if (currentUser && currentUser.emailVerified) {
            updateProfileUI();
            openAuthScreen('PROFILE');
        } else if (fbAuth && fbAuth.currentUser && !fbAuth.currentUser.emailVerified) {
            openAuthScreen('VERIFY');
        } else {
            openAuthScreen('REGISTER');
        }
    });

    document.getElementById('btnCloseAuthScreen').addEventListener('click', closeAuthScreen);

    // Botones "Continuar con Google" (pantallas de Inicio de sesión y Registro)
    document.querySelectorAll('[data-google-signin]').forEach(btn => {
        btn.addEventListener('click', () => signInWithGoogle(btn.dataset.googleSignin, btn));
    });

    // Cambiar entre pantalla exclusiva de Registro y pantalla exclusiva de Login
    document.getElementById('btnGoToLoginView').addEventListener('click', () => {
        document.getElementById('loginErrorMsg').style.display = 'none';
        openAuthScreen('LOGIN');
    });

    document.getElementById('btnGoToRegisterView').addEventListener('click', () => {
        document.getElementById('regErrorMsg').style.display = 'none';
        openAuthScreen('REGISTER');
    });

    // Subir foto en pantalla de Registro
    document.getElementById('btnPickRegAvatar').addEventListener('click', () => {
        document.getElementById('inputRegAvatar').click();
    });

    document.getElementById('inputRegAvatar').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            pendingRegAvatarDataUrl = await compressAvatarFile(file);
            const img = document.getElementById('regAvatarImg');
            img.src = pendingRegAvatarDataUrl;
            img.style.display = 'block';
            document.getElementById('regAvatarPlaceholder').style.display = 'none';
        } catch {
            showToast('No se pudo procesar la imagen.', 'error');
        }
    });

    // Formulario exclusivo de Registro
    document.getElementById('registerForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!fbAuth) return showToast('Error cargando el servicio de cuentas.', 'error');

        const name = document.getElementById('regNameInput').value.trim();
        const role = document.getElementById('regRoleInput').value.trim();
        const email = document.getElementById('regEmailInput').value.trim();
        const password = document.getElementById('regPasswordInput').value;
        const confirmPass = document.getElementById('regPasswordConfirmInput').value;
        const errBox = document.getElementById('regErrorMsg');
        const submitBtn = document.getElementById('btnRegisterSubmit');

        errBox.style.display = 'none';

        if (password !== confirmPass) {
            errBox.textContent = 'Las contraseñas no coinciden.';
            errBox.style.display = 'block';
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Creando cuenta...';

        try {
            state.profile.name = name;
            state.profile.role = role;
            if (pendingRegAvatarDataUrl) {
                state.profile.avatar = pendingRegAvatarDataUrl;
            }
            saveState();

            const cred = await fbAuth.createUserWithEmailAndPassword(email, password);
            await cred.user.sendEmailVerification();
            document.getElementById('regPasswordInput').value = '';
            document.getElementById('regPasswordConfirmInput').value = '';
        } catch (err) {
            errBox.textContent = getSpanishAuthError(err.code);
            errBox.style.display = 'block';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Registrarse y enviar correo de verificación';
        }
    });

    // Formulario exclusivo de Inicio de Sesión
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!fbAuth) return showToast('Error cargando el servicio de cuentas.', 'error');

        const email = document.getElementById('loginEmailInput').value.trim();
        const password = document.getElementById('loginPasswordInput').value;
        const errBox = document.getElementById('loginErrorMsg');
        const submitBtn = document.getElementById('btnLoginSubmit');

        errBox.style.display = 'none';
        submitBtn.disabled = true;
        submitBtn.textContent = 'Comprobando...';

        try {
            const cred = await fbAuth.signInWithEmailAndPassword(email, password);
            await cred.user.reload();
            if (cred.user.emailVerified) {
                document.getElementById('loginPasswordInput').value = '';
                currentUser = cred.user;
                updateSessionTimestamp();
                document.getElementById('authFullScreen').style.display = 'none';
                await handleVerifiedUserSession(cred.user);
            }
        } catch (err) {
            errBox.textContent = getSpanishAuthError(err.code);
            errBox.style.display = 'block';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Entrar en mi cuenta';
        }
    });

    // Verificación de correo
    document.getElementById('btnCheckVerified').addEventListener('click', async () => {
        const user = fbAuth ? fbAuth.currentUser : null;
        const msgBox = document.getElementById('verifyStatusMsg');
        if (!user) return;

        msgBox.style.display = 'none';
        try {
            await user.reload();
            if (user.emailVerified) {
                currentUser = user;
                updateSessionTimestamp();
                document.getElementById('authFullScreen').style.display = 'none';
                await handleVerifiedUserSession(user);
            } else {
                msgBox.style.color = 'var(--danger)';
                msgBox.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                msgBox.style.background = 'rgba(239, 68, 68, 0.15)';
                msgBox.textContent = 'Aún no consta como confirmado. Abre el enlace que te llegó al correo y vuelve a pulsar aquí.';
                msgBox.style.display = 'block';
            }
        } catch {
            msgBox.textContent = 'No se pudo comprobar en este momento. Inténtalo de nuevo.';
            msgBox.style.display = 'block';
        }
    });

    document.getElementById('btnResendVerifyEmail').addEventListener('click', async () => {
        const user = fbAuth ? fbAuth.currentUser : null;
        const msgBox = document.getElementById('verifyStatusMsg');
        if (!user) return;

        try {
            await user.sendEmailVerification();
            msgBox.style.color = 'var(--accent)';
            msgBox.style.borderColor = 'rgba(16, 185, 129, 0.4)';
            msgBox.style.background = 'rgba(16, 185, 129, 0.14)';
            msgBox.textContent = 'Correo reenviado. Revisa tu bandeja de entrada o Spam.';
            msgBox.style.display = 'block';
        } catch (err) {
            msgBox.textContent = getSpanishAuthError(err.code);
            msgBox.style.display = 'block';
        }
    });

    document.getElementById('btnCancelVerify').addEventListener('click', async () => {
        if (fbAuth) await fbAuth.signOut();
        openAuthScreen('REGISTER');
    });

    document.getElementById('btnAuthResetPass').addEventListener('click', async () => {
        const email = document.getElementById('loginEmailInput').value.trim();
        if (!email) {
            showToast('Escribe primero tu correo electrónico arriba y luego pulsa recuperar contraseña.', 'error');
            return;
        }
        try {
            await fbAuth.sendPasswordResetEmail(email);
            showToast('Te hemos enviado un correo para restablecer tu contraseña.', 'success');
        } catch (err) {
            showToast(getSpanishAuthError(err.code), 'error');
        }
    });

    // Gestión de Foto y Datos de Perfil
    document.getElementById('btnChangeProfileAvatar').addEventListener('click', () => {
        document.getElementById('inputProfileAvatar').click();
    });

    document.getElementById('inputProfileAvatar').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            state.profile.avatar = await compressAvatarFile(file);
            saveState();
            updateProfileUI();
        } catch {
            showToast('No se pudo cargar la foto.', 'error');
        }
        e.target.value = '';
    });

    document.getElementById('btnRemoveProfileAvatar').addEventListener('click', () => {
        state.profile.avatar = '';
        saveState();
        updateProfileUI();
    });

    document.getElementById('btnSaveProfile').addEventListener('click', () => {
        state.profile.name = document.getElementById('profileNameInput').value.trim();
        state.profile.role = document.getElementById('profileRoleInput').value.trim();
        state.profile.company = document.getElementById('profileCompanyInput').value.trim();
        state.profile.bio = document.getElementById('profileBioInput').value.trim();
        state.profile.vacationDays = parseInt(document.getElementById('profileVacationDaysInput').value, 10) || 30;

        saveState();
        updateProfileUI();
        triggerRenderAll();
        showToast('Perfil guardado y sincronizado en todos tus dispositivos.', 'success');
    });

    document.querySelectorAll('.btn-open-legal-action').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const legalModal = document.getElementById('legalModal');
            if (legalModal) legalModal.classList.add('modal--open');
        });
    });

    document.getElementById('btnAuthLogout').addEventListener('click', async () => {
        if (!await confirmDialog('¿Seguro que deseas cerrar sesión?', { confirmText: 'Cerrar sesión' })) return;
        if (!fbAuth) return;
        flushOnHide();
        if (pushInFlight) await pushInFlight;
        await fbAuth.signOut();
        localStorage.removeItem('shifterpro_synced_uid');
        setLastSynced(null);
        clearSessionTimestamp();
        currentUser = null;
        updateProfileUI();
        openAuthScreen('LOGIN');
    });
}
