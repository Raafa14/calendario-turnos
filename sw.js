// Service worker de ShifterPro: la app funciona sin conexión y carga al instante.
// Estrategia: archivos propios "network-first" (siempre la última versión si hay red,
// copia guardada si no la hay) y librerías externas versionadas "cache-first".
const CACHE_VERSION = 'shifterpro-v45';
const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './manifest.json',
    './icono.png',
    './icono.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/apple-touch-icon.png',
    './legal.html',
    './js/main.js',
    './js/state.js',
    './js/utils.js',
    './js/payroll.js',
    './js/syncdiff.js',
    './js/backups.js',
    './js/dayops.js',
    './js/ics.js',
    './js/reminders.js',
    './js/calendar.js',
    './js/cloud.js',
    './js/cycle.js',
    './js/finance.js',
    './js/gym.js',
    './js/shifts.js',
    './js/tasks.js',
    './js/yearly.js'
];
const CDN_HOSTS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then(cache => cache.addAll(APP_SHELL.map(url => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

async function networkFirst(request) {
    const cache = await caches.open(CACHE_VERSION);
    try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response && response.ok) cache.put(request, response.clone());
        return response;
    } catch (err) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') {
            const shell = await cache.match('./index.html');
            if (shell) return shell;
        }
        throw err;
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
    return response;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    if (url.origin === self.location.origin) {
        event.respondWith(networkFirst(request));
    } else if (CDN_HOSTS.includes(url.hostname)) {
        event.respondWith(cacheFirst(request));
    }
    // Resto (Firebase/Firestore, etc.) va directo a la red sin pasar por la caché
});

// Al tocar una notificación de recordatorio, abre (o enfoca) la app
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
            for (const client of list) {
                if ('focus' in client) return client.focus();
            }
            return self.clients.openWindow('./index.html');
        })
    );
});
