# ShifterPro

Calendario de turnos con nómina, finanzas, tareas, gimnasio y ciclo. Web app estática (HTML + módulos JS), instalable como app (PWA) y con sincronización en la nube mediante Firebase.

## Desarrollo

No necesita compilación. Para probar en local:

```bash
npm run serve        # abre http://localhost:8765
```

Pruebas y revisión de código (Node 22):

```bash
npm ci
npm test             # cálculos de nómina, festivos, sincronización, .ics y PIN
npm run lint
```

GitHub Actions ejecuta `lint` y `test` en cada push y pull request.

## Estructura

- `index.html`, `styles.css`: interfaz.
- `js/main.js`: arranque, pestañas y ajustes.
- `js/payroll.js`: cálculos de nómina y festivos (sin DOM, probado).
- `js/syncdiff.js`: sincronización por cambios con la nube (probado).
- `js/ics.js`: exportación a calendario `.ics` (probado).
- `js/utils.js`: escape de HTML, avisos, diálogos y hash del PIN.
- `js/yearly.js`, `js/reminders.js`: resumen anual y recordatorios.
- `sw.js`: service worker para uso sin conexión.
- `firestore.rules`: reglas de seguridad recomendadas para Firestore.

## Publicar una versión nueva

Sube `CACHE_VERSION` en `sw.js` y `APP_VERSION` en `js/state.js`. Ya no hace falta añadir `?v=N` a los archivos.

## Inicio de sesión con Google

La app permite entrar con Google (Firebase Authentication). Para que funcione hay que, una sola vez:

1. Firebase Console → proyecto `shifterpro-rafa` → **Authentication → Sign-in method** → **Google** → Activar, elegir correo de asistencia y Guardar.
2. **Authentication → Settings → Authorized domains**: añadir el dominio donde se publica la app (por ejemplo `raafa14.github.io`). `localhost` ya viene autorizado.
