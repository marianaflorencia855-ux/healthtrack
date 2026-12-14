# HealthTrack API — Referencia

> Estado: este documento cubre la sección general, el módulo **Pacientes** (`/api/patients`) y el módulo **Métricas de salud** (`/api/health-metrics`). Los módulos de autenticación, citas y notificaciones aún no están documentados aquí.

## General

### URL base y formato

- URL base en desarrollo: `http://localhost:3000` (el puerto se configura con la variable de entorno `PORT`).
- Todos los endpoints cuelgan de `/api/...`.
- Las peticiones con cuerpo usan JSON (`Content-Type: application/json`) y las respuestas son JSON.
- CORS: solo se aceptan los orígenes `http://localhost:3000` y `http://127.0.0.1:3000` (con credenciales).

### Autenticación

- El token JWT se obtiene con `POST /api/auth/login` (la respuesta incluye `token` y `user`) o con `POST /api/auth/register`.
- Se envía en cada petición protegida en la cabecera `Authorization: Bearer <token>`.
- El token dura 24 horas.
- Errores de autenticación (comunes a todos los endpoints protegidos):
  - `401` `{ "error": "No token provided" }`: falta la cabecera o no empieza por `Bearer `.
  - `401` `{ "error": "Invalid or expired token" }`: token inválido o caducado.
  - `403` `{ "error": "Insufficient permissions" }`: el rol del usuario no está permitido en ese endpoint.

### Roles

- `admin`: acceso total a pacientes (listar todos, crear, modificar, eliminar).
- `doctor`: lista los pacientes que tiene asignados; puede crear y modificar pacientes; consulta el detalle de cualquier paciente (ver notas en `GET /api/patients/:id`).
- `patient`: solo ve su propio registro; no puede crear, modificar ni eliminar pacientes.

### Formato de respuestas

```json
// Colección
{ "data": [ ... ], "count": 3 }

// Recurso
{ "data": { ... } }

// Mensaje
{ "message": "Patient deleted" }

// Error
{ "error": "descripción del error" }
```

Códigos de estado usados: `200`, `201`, `400`, `401`, `403`, `404`, `409`, `429`, `500`.

Los errores no capturados por las rutas los gestiona un handler global. En desarrollo (`NODE_ENV` distinto de `production`) su cuerpo es `{ "error": <mensaje>, "stack": <traza>, "code": <código> }`; en producción es `{ "error": "Internal server error" }` para errores 5xx.

### Rate limiting

- Límite: 100 peticiones por IP en una ventana de 60 segundos.
- Cabeceras en cada respuesta: `X-RateLimit-Limit`, `X-RateLimit-Remaining` y `X-RateLimit-Reset` (marca de tiempo Unix en segundos en que se reinicia la ventana).
- Al superar el límite: `429` `{ "error": "Too many requests. Please try again later." }`.

---

## Pacientes

Prefijo: `/api/patients`. Todos los endpoints requieren autenticación.

### Objeto paciente

| Campo                | Tipo           | Descripción                                                          |
| -------------------- | -------------- | -------------------------------------------------------------------- |
| `id`                 | number         | Identificador del paciente                                           |
| `user_id`            | number         | Usuario asociado                                                     |
| `date_of_birth`      | string         | `YYYY-MM-DD`                                                         |
| `gender`             | string \| null | `male`, `female` o `other`                                           |
| `blood_type`         | string \| null | `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`                     |
| `allergies`          | string \| null | Array JSON serializado como texto (por ejemplo `"[\"penicilina\"]"`) |
| `emergency_contact`  | string \| null | Nombre del contacto de emergencia                                    |
| `emergency_phone`    | string \| null | Teléfono del contacto de emergencia (ver formato en POST)            |
| `assigned_doctor_id` | number \| null | Usuario doctor asignado                                              |
| `created_at`         | string         | Fecha de creación                                                    |
| `name`               | string         | Nombre del usuario del paciente                                      |
| `email`              | string         | Email del usuario del paciente                                       |
| `doctor_name`        | string \| null | Nombre del doctor asignado                                           |

Ejemplo:

```json
{
  "id": 4,
  "user_id": 12,
  "date_of_birth": "1985-03-21",
  "gender": "female",
  "blood_type": "O+",
  "allergies": "[\"penicilina\"]",
  "emergency_contact": "Lucía Pérez",
  "emergency_phone": "+34 612 345 678",
  "assigned_doctor_id": 2,
  "created_at": "2024-05-10 09:30:00",
  "name": "Marta Pérez",
  "email": "marta.perez@example.com",
  "doctor_name": "Dr. Ejemplo"
}
```

### GET /api/patients

Lista los pacientes visibles para el usuario.

**Autenticación**: requerida
**Roles**: `admin`, `doctor`, `patient`

- `admin`: todos los pacientes.
- `doctor`: solo los pacientes con `assigned_doctor_id` igual a su usuario.
- `patient`: solo su propio registro.

**Respuestas**

- `200`: `{ "data": [ <paciente>, ... ], "count": 1 }`
- `401`: ver errores de autenticación.
- `500`: `{ "error": "Failed to fetch patients" }`

### GET /api/patients/:id

Devuelve un paciente por su id.

**Autenticación**: requerida
**Roles**: `admin`, `doctor`, `patient`

- `patient`: solo puede ver su propio registro; si pide otro recibe `404`.
- `doctor` y `admin`: pueden ver cualquier paciente, incluidos los que no tienen asignados.

**Parámetros de ruta**: `id` (number, obligatorio): id del paciente.

**Respuestas**

- `200`: `{ "data": <paciente> }`
- `400`: `{ "error": "Invalid patient id" }` si `id` no es numérico.
- `401`: ver errores de autenticación.
- `404`: `{ "error": "Patient not found" }` si no existe o, para `patient`, no es suyo.
- `500`: `{ "error": "Failed to fetch patient" }`

### POST /api/patients

Crea un paciente.

**Autenticación**: requerida
**Roles**: `admin`, `doctor`

**Body**

| Campo                | Tipo           | Obligatorio | Validaciones                                     |
| -------------------- | -------------- | ----------- | ------------------------------------------------ |
| `user_id`            | number         | sí          | No puede estar vacío (`user_id is required`)     |
| `date_of_birth`      | string         | sí          | Formato `YYYY-MM-DD`                             |
| `gender`             | string         | no          | `male`, `female` u `other`                       |
| `blood_type`         | string         | no          | `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-` |
| `allergies`          | string[]       | no          | Se guarda serializado como JSON                  |
| `emergency_contact`  | string         | no          | Sin validación de formato                        |
| `emergency_phone`    | string \| null | no          | Ver abajo                                        |
| `assigned_doctor_id` | number         | no          | Sin validación en la API                         |

**Formato de `emergency_phone`**

Si se envía, debe ser un string no vacío (tras quitar espacios en los extremos) que contenga solo dígitos, espacios, `-`, `.`, `(`, `)` y, opcionalmente, un `+` únicamente al inicio, con entre 7 y 15 dígitos en total.

- Válidos: `"+34 612 345 678"`, `"(555) 123-4567"`.
- Inválidos: `"abc"`, `"+34+612345678"` (`+` que no está al inicio), `"12345"` (menos de 7 dígitos), `""` (vacío), cualquier valor que no sea string (por ejemplo un número).
- Omitirlo o enviar `null` es válido; en POST ambos dejan el campo en `null`.
- Los espacios al inicio y al final se eliminan antes de guardar.

**Ejemplo de petición**

```json
{
  "user_id": 12,
  "date_of_birth": "1985-03-21",
  "gender": "female",
  "blood_type": "O+",
  "allergies": ["penicilina"],
  "emergency_contact": "Lucía Pérez",
  "emergency_phone": "+34 612 345 678",
  "assigned_doctor_id": 2
}
```

**Respuestas**

- `201`: `{ "data": <paciente> }`
- `400` (el primero que falle, en este orden):
  - `{ "error": "user_id is required" }`
  - `{ "error": "date_of_birth is required" }`
  - `{ "error": "date_of_birth must be in YYYY-MM-DD format" }`
  - `{ "error": "gender must be male, female or other" }`
  - `{ "error": "invalid blood_type" }`
  - `{ "error": "Invalid emergency_phone format" }`
- `401`, `403`: ver errores de autenticación (`patient` recibe `403`).
- `500`: `{ "error": "<mensaje>" }`. Los fallos de la base de datos (por ejemplo, un `user_id` o `assigned_doctor_id` inexistente) se devuelven aquí con el mensaje del error; su texto exacto no está definido por la API.

### PUT /api/patients/:id

Actualiza parcialmente un paciente: solo se modifican los campos presentes en el body.

**Autenticación**: requerida
**Roles**: `admin`, `doctor` (cualquier doctor puede modificar cualquier paciente; no se comprueba la asignación)

**Parámetros de ruta**: `id` (number, obligatorio): id del paciente.

**Body**: todos los campos son opcionales.

| Campo                | Tipo           | Validaciones                                                                          |
| -------------------- | -------------- | ------------------------------------------------------------------------------------- |
| `date_of_birth`      | string         | Formato `YYYY-MM-DD`                                                                  |
| `gender`             | string         | `male`, `female` u `other`                                                            |
| `blood_type`         | string         | `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`                                      |
| `allergies`          | string[]       | Se guarda serializado como JSON                                                       |
| `emergency_contact`  | string         | Sin validación de formato                                                             |
| `emergency_phone`    | string \| null | Mismo formato que en POST. Enviar `null` borra el valor; omitirlo lo deja sin cambios |
| `assigned_doctor_id` | number         | Sin validación en la API                                                              |

Ejemplo:

```json
{ "emergency_phone": "(555) 123-4567" }
```

Borrar el teléfono:

```json
{ "emergency_phone": null }
```

**Respuestas**

- `200`: `{ "data": <paciente actualizado> }`. Si el body no contiene campos modificables, devuelve el paciente sin cambios.
- `400`:
  - `{ "error": "Invalid patient id" }`
  - `{ "error": "date_of_birth must be in YYYY-MM-DD format" }`
  - `{ "error": "gender must be male, female or other" }`
  - `{ "error": "invalid blood_type" }`
  - `{ "error": "Invalid emergency_phone format" }` (incluye `""` y valores que no son string)
- `401`, `403`: ver errores de autenticación.
- `404`: `{ "error": "Patient not found" }`
- `500`: `{ "error": "Failed to update patient" }`

**Notas**: la validación de `gender`, `blood_type` y `date_of_birth` solo se aplica a valores "truthy"; un valor vacío (por ejemplo `""`) no se rechaza con 400 y se guarda tal cual, salvo que la base de datos lo rechace (en ese caso, `500`).

### DELETE /api/patients/:id

Elimina un paciente.

**Autenticación**: requerida
**Roles**: solo `admin`

**Parámetros de ruta**: `id` (number, obligatorio).

**Respuestas**

- `200`: `{ "message": "Patient deleted" }`
- `400`: `{ "error": "Invalid patient id" }`
- `401`, `403`: ver errores de autenticación.
- `404`: `{ "error": "Patient not found" }`
- `500`: `{ "error": "Failed to delete patient" }`

**Notas**: el borrado es definitivo. Si el paciente tiene registros relacionados (por ejemplo citas), el comportamiento no se ha podido determinar leyendo el código de este módulo.

---

## Métricas de salud

Prefijo: `/api/health-metrics`. Todos los endpoints requieren autenticación.

**Control de acceso (comportamiento actual)**: los tres endpoints solo exigen un token válido. No hay restricción por rol ni comprobación de que el paciente sea el propio del usuario o esté asignado a él. Cualquier usuario autenticado (`admin`, `doctor` o `patient`) puede:

- leer las métricas y el resumen de **cualquier** paciente, indicando su `patientId`;
- registrar métricas para **cualquier** `patient_id`.

Esto no coincide con las reglas por rol descritas en `CLAUDE.md` (paciente: solo su propio registro; doctor: solo sus pacientes asignados). Mientras no se cambie el código, un cliente no puede asumir que la API limite los datos por rol.

### Objeto métrica

| Campo              | Tipo           | Descripción                                                                                                                                |
| ------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`               | number         | Identificador de la métrica                                                                                                                |
| `patient_id`       | number         | Paciente al que pertenece la medición                                                                                                      |
| `metric_type`      | string         | `blood_pressure`, `glucose`, `weight`, `heart_rate`, `temperature` u `oxygen_saturation`                                                   |
| `value`            | number         | Valor principal. Es el valor que se compara con los umbrales de `blood_pressure` (la API no indica si es la sistólica; ver Sin determinar) |
| `secondary_value`  | number \| null | Segundo valor (por ejemplo, la diastólica). No interviene en el estado ni en las alertas                                                   |
| `unit`             | string         | Unidad tal como la envió el cliente                                                                                                        |
| `recorded_at`      | string         | Fecha y hora de la medición tal como se envió                                                                                              |
| `recorded_by`      | number \| null | Id del usuario que registró la métrica (el usuario del token)                                                                              |
| `recorded_by_name` | string \| null | Nombre de ese usuario. Viene del `LEFT JOIN` con `users`                                                                                   |
| `notes`            | string \| null | Notas libres                                                                                                                               |
| `created_at`       | string         | Fecha de creación del registro, asignada por la base de datos (`YYYY-MM-DD HH:MM:SS`, hora UTC)                                            |

Ejemplo:

```json
{
  "id": 101,
  "patient_id": 4,
  "metric_type": "blood_pressure",
  "value": 142,
  "secondary_value": 88,
  "unit": "mmHg",
  "recorded_at": "2026-11-10T08:30:00",
  "recorded_by": 2,
  "recorded_by_name": "Dr. Ejemplo",
  "notes": null,
  "created_at": "2026-11-10 08:31:12"
}
```

### Umbrales de estado

El campo `status` del resumen (y el disparo de notificaciones al registrar) se calcula con la función `checkMetricStatus` a partir del **último valor** (`value`). Los valores normales incluyen sus extremos. Un valor que no es normal ni crítico es `warning`. El `weight` nunca genera estado de alerta.

| `metric_type`       | `normal`                         | `critical`                       | `warning` (resto de valores no normales ni críticos) |
| ------------------- | -------------------------------- | -------------------------------- | ---------------------------------------------------- |
| `blood_pressure`    | `value >= 90 && value <= 120`    | `value > 140 \|\| value < 80`    | 80–89 y 121–140                                      |
| `glucose`           | `value >= 70 && value <= 100`    | `value > 125 \|\| value < 54`    | 54–69 y 101–125                                      |
| `heart_rate`        | `value >= 60 && value <= 100`    | `value > 120 \|\| value < 50`    | 50–59 y 101–120                                      |
| `temperature`       | `value >= 36.1 && value <= 37.2` | `value > 38.0 \|\| value < 35.5` | 35.5–36.09 y 37.21–38.0                              |
| `oxygen_saturation` | `value >= 95 && value <= 100`    | `value < 90`                     | 90–94 y valores mayores de 100                       |
| `weight`            | siempre `normal`                 | nunca                            | nunca                                                |

### GET /api/health-metrics/:patientId

Lista las métricas de un paciente, de la más reciente a la más antigua según `recorded_at`.

**Autenticación**: requerida
**Roles**: `admin`, `doctor`, `patient`. No hay distinción: todos reciben las mismas métricas de cualquier paciente (ver control de acceso).

**Parámetros de ruta**

- `patientId` (number, obligatorio): id del paciente.

**Query** (todos opcionales, no se validan)

- `type` (string): solo devuelve métricas de ese `metric_type`. Un valor desconocido no da error: devuelve una lista vacía.
- `dateFrom` (string): devuelve métricas con `recorded_at >= dateFrom`. La comparación es textual sobre `recorded_at`, así que el formato debe coincidir con el de las fechas guardadas (por ejemplo `2026-11-01` o `2026-11-01T00:00:00`).
- `dateTo` (string): devuelve métricas con `recorded_at <= dateTo`. Misma comparación textual que `dateFrom`.

**Respuestas**

- `200`: `{ "data": [ <métrica>, ... ], "count": 1 }`. Si el paciente no existe o no tiene métricas, la lista es vacía (no hay `404`). No hay paginación.

  ```json
  {
    "data": [
      {
        "id": 98,
        "patient_id": 4,
        "metric_type": "heart_rate",
        "value": 74,
        "secondary_value": null,
        "unit": "bpm",
        "recorded_at": "2026-11-10T08:30:00",
        "recorded_by": 2,
        "notes": null,
        "created_at": "2026-11-10 08:31:12",
        "recorded_by_name": "Dr. Ejemplo"
      }
    ],
    "count": 1
  }
  ```

- `400`: `{ "error": "Invalid patientId" }` si `patientId` no es numérico.
- `401`: ver errores de autenticación.
- `500`: `{ "error": "Failed to fetch metrics" }`

### GET /api/health-metrics/:patientId/summary

Devuelve un resumen por tipo de métrica del paciente: último valor, media, mínimo, máximo, número de registros, tendencia y estado del último valor. Los tipos sin registros no aparecen en la lista.

**Autenticación**: requerida
**Roles**: `admin`, `doctor`, `patient`. No hay distinción por rol (ver control de acceso).

**Parámetros de ruta**

- `patientId` (number, obligatorio): id del paciente.

**Respuestas**

- `200`: `{ "data": [ <resumen>, ... ] }`. No incluye `count`. El orden de los elementos sigue el orden fijo `blood_pressure`, `glucose`, `weight`, `heart_rate`, `temperature`, `oxygen_saturation`. Si el paciente no existe, `data` es `[]` (no hay `404`).

  ```json
  {
    "data": [
      {
        "metric_type": "glucose",
        "latest_value": 132,
        "latest_secondary_value": null,
        "latest_recorded_at": "2026-11-12T07:45:00",
        "avg_value": 108.4,
        "min_value": 89,
        "max_value": 132,
        "count": 9,
        "trend": "rising",
        "status": "critical"
      }
    ]
  }
  ```

  Campos de cada resumen:
  - `latest_value`, `latest_secondary_value`, `latest_recorded_at`: datos de la medición más reciente (por `recorded_at`).
  - `avg_value`: media de todos los `value` del tipo, redondeada a 1 decimal.
  - `min_value`, `max_value`: mínimo y máximo de todos los `value` del tipo.
  - `count`: número de registros del tipo.
  - `trend`: `rising`, `falling` o `stable`. Con menos de 6 registros siempre es `stable`. Si hay 6 o más, compara la media de los 3 más recientes con la de los 3 anteriores; solo cuenta como cambio si la diferencia supera el 3 % de la media de los 3 anteriores.
  - `status`: `normal`, `warning` o `critical`, según los umbrales de la tabla anterior aplicados a `latest_value`. Para `weight` es siempre `normal`.

- `400`: `{ "error": "Invalid patientId" }` si `patientId` no es numérico.
- `401`: ver errores de autenticación.
- `500`: `{ "error": "Failed to fetch summary" }`

### POST /api/health-metrics

Registra una medición. Si el valor queda fuera del rango normal, la API crea además una notificación automática (ver notas).

**Autenticación**: requerida
**Roles**: `admin`, `doctor`, `patient`. Cualquier usuario autenticado puede registrar una métrica para cualquier `patient_id`. El campo `recorded_by` toma el id del usuario del token.

**Body**

| Campo             | Tipo   | Obligatorio | Validaciones                                                                                                                                          |
| ----------------- | ------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patient_id`      | number | sí          | No puede ser falsy (`0`, `""`, `null`, etc.). La API no comprueba que el paciente exista (ver `500`)                                                  |
| `metric_type`     | string | sí          | Debe ser uno de: `blood_pressure`, `glucose`, `weight`, `heart_rate`, `temperature`, `oxygen_saturation`                                              |
| `value`           | number | sí          | No puede ser `null` ni `undefined`. Debe poder convertirse a número (un string numérico como `"120"` es válido). No puede ser negativo; `0` es válido |
| `secondary_value` | number | no          | No se valida. Se guarda tal cual                                                                                                                      |
| `unit`            | string | sí          | Solo se comprueba que no esté vacía. No se valida contra una lista de unidades                                                                        |
| `recorded_at`     | string | sí          | Debe empezar por `YYYY-MM-DDTHH:MM` (por ejemplo `2026-11-10T08:30:00`). El resto no se valida                                                        |
| `notes`           | string | no          | No se valida                                                                                                                                          |

Ejemplo de petición:

```json
{
  "patient_id": 4,
  "metric_type": "blood_pressure",
  "value": 142,
  "secondary_value": 88,
  "unit": "mmHg",
  "recorded_at": "2026-11-10T08:30:00",
  "notes": "Medido en reposo"
}
```

**Respuestas**

- `201`: `{ "data": <métrica> }`. La respuesta no incluye el estado de la medición ni la notificación creada.
- `400`: `{ "error": "<mensaje>" }`, con el primero de estos mensajes que falle (en este orden):
  - `patient_id is required`
  - `metric_type is required`
  - `value is required`
  - `unit is required`
  - `recorded_at is required`
  - `metric_type must be one of: blood_pressure, glucose, weight, heart_rate, temperature, oxygen_saturation`
  - `value must be a number`
  - `value must be positive`
  - `recorded_at must be ISO 8601 format`
- `401`: ver errores de autenticación.
- `500`: `{ "error": "<mensaje>" }`. El mensaje es el del error capturado, no un texto fijo, y se devuelve también en producción. Se produce, entre otros casos, si falla la inserción o la creación de la notificación. El texto exacto del error de base de datos (por ejemplo, un `patient_id` que no existe) no está definido por la API y no se ha verificado en ejecución.

**Notas**

- **Notificación automática**: si el `status` calculado para el valor enviado es `warning` o `critical`, se crea una notificación en el módulo de notificaciones. No se crea para `weight`, ni para valores normales.
  - Tipo `warning`: `type` = `metric_warning`, `severity` = `warning`, `title` = `<tipo> advertencia`.
  - Tipo `critical`: `type` = `metric_critical`, `severity` = `critical`, `title` = `<tipo> crítico`.
  - En ambos casos: `message` = `Nivel de <tipo> fuera de rango normal`, `patient_id` = `patient_id` de la medición y `related_metric_id` = id de la métrica.
  - `<tipo>` es el `metric_type` con los guiones bajos sustituidos por espacios, por ejemplo `blood pressure`, `heart rate` u `oxygen saturation`. Así, un registro de glucosa crítica produce el título `glucose crítico`.
  - El mensaje no incluye el valor medido.
  - Las notificaciones se consultan con `GET /api/notifications` (módulo de notificaciones, todavía sin documentar en este archivo). Según el rol, ven notificaciones todos los admin, solo los doctores de sus pacientes asignados y solo los pacientes su propio registro.
- **Orden de operaciones**: la métrica se guarda antes de crear la notificación y no hay transacción entre ambas. Si la creación de la notificación falla, la respuesta es `500` pero la métrica ya está guardada.
- **Validación de `value`**: un string vacío `""` pasa la validación, porque `Number("")` es `0`. Se guarda así y, al calcular el estado, se evalúa como `0`. Con `metric_type` `glucose`, eso dispara una alerta crítica.
- **Auditoría**: cada `POST` exitoso queda registrado en el log de auditoría del servidor, con el cuerpo de la petición (las claves con datos sensibles se ocultan). Este log no es accesible por la API.
