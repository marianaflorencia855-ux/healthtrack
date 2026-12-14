# HealthTrack API

API REST de seguimiento de salud con dashboard visual interactivo.

## Cómo ejecutarlo

### Requisitos

- [Node.js](https://nodejs.org) 22 o superior (incluye npm)
- [Git](https://git-scm.com)

<img width="1103" height="737" alt="Captura de pantalla 2026-12-14 a las 12 15 38 p  m" src="https://github.com/user-attachments/assets/73e3db5d-9759-485b-91a2-faef7807002e" />



### Pasos

1. Clona el repositorio (sustituye `URL-DEL-REPOSITORIO` por la que aparece en el botón **Code** de GitHub) y entra en la carpeta:

   ```bash
   git clone URL-DEL-REPOSITORIO healthtrack-api
   cd healthtrack-api
   ```

2. Instala las dependencias:

   ```bash
   npm install
   ```

3. Crea la base de datos con datos de ejemplo. Este comando borra los datos que ya existan:

   ```bash
   npm run db:seed
   ```

4. Arranca el servidor:

   ```bash
   npm run dev
   ```

5. Abre http://localhost:3000 en el navegador. Para detener el servidor, pulsa `Ctrl + C`.

El dashboard carga Tailwind y Chart.js desde un CDN, así que necesita conexión a internet.

### Versión compilada

```bash
npm run build
npm start
```

> **Aviso:** es un proyecto de curso con fallos de seguridad conocidos (por ejemplo, la clave JWT está escrita en el código). No lo despliegues en producción ni cargues datos reales.

## Usuarios de ejemplo

**Login rápido en el dashboard:**

- Admin: `admin@healthtrack.com` / `Admin123!`
- Doctor: `elena.martinez@healthtrack.com` / `Doctor123!`
- Paciente: `carlos.ruiz@email.com` / `Patient123!`

## Stack

- **Runtime**: Node.js + TypeScript
- **Framework**: Express
- **Base de datos**: SQLite con better-sqlite3
- **Auth**: JWT + bcrypt
- **Tests**: Vitest
- **Frontend**: HTML + Tailwind CSS + Chart.js (sin build step)

## Endpoints principales

Referencia detallada (parcial: general, pacientes y métricas de salud): [docs/API.md](docs/API.md)

```
POST   /api/auth/register
POST   /api/auth/login

GET    /api/patients
GET    /api/patients/:id
POST   /api/patients
PUT    /api/patients/:id
DELETE /api/patients/:id

GET    /api/appointments
GET    /api/appointments/:id
POST   /api/appointments
PUT    /api/appointments/:id
DELETE /api/appointments/:id

GET    /api/health-metrics/:patientId
GET    /api/health-metrics/:patientId/summary
POST   /api/health-metrics

GET    /api/notifications
GET    /api/notifications/unread-count
PATCH  /api/notifications/:id/read
```

Todas las rutas (excepto auth) requieren `Authorization: Bearer <token>`.

## Scripts

```bash
npm run dev          # Servidor desarrollo con hot-reload
npm run build        # Compilar TypeScript
npm test             # Ejecutar tests
npm run db:seed      # Poblar base de datos
npm run db:reset     # Reset completo de la base de datos
```

## Variables de entorno

| Variable   | Default          | Descripción                          |
| ---------- | ---------------- | ------------------------------------ |
| `PORT`     | `3000`           | Puerto del servidor                  |
| `DB_PATH`  | `healthtrack.db` | Ruta del archivo SQLite              |
| `NODE_ENV` | `development`    | Entorno (`development`/`production`) |

Ver `CLAUDE.md` para documentación completa del proyecto.
