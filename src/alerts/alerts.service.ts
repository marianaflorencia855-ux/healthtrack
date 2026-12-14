import { getDb } from "../database/connection";
import type { TokenPayload } from "../auth/auth.types";
import type { Alert, AlertRow, CreateAlertInput } from "./alerts.types";

/** Error con estado HTTP y un mensaje seguro para el cliente. */
export class AlertError extends Error {
  status: number;

  /**
   * @param status Código HTTP
   * @param message Mensaje para el cliente (sin datos de pacientes)
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = "AlertError";
    this.status = status;
  }
}

/**
 * Convierte una fila de la base de datos a la representación camelCase de la API.
 *
 * @param row Fila de la tabla alerts
 * @returns Alerta
 */
function toAlert(row: AlertRow): Alert {
  return {
    id: row.id,
    patientId: row.patient_id,
    metricType: row.metric_type,
    value: row.value,
    severity: row.severity,
    createdAt: row.created_at,
    acknowledged: row.acknowledged === 1,
  };
}

/**
 * Inserta una alerta. Usa la conexión compartida, así que dentro de un db.transaction participa en ella.
 *
 * @param input Datos de la alerta
 * @returns Id creado
 */
export function createAlert(input: CreateAlertInput): number {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO alerts (patient_id, metric_id, metric_type, value, severity, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.patientId,
      input.metricId,
      input.metricType,
      input.value,
      input.severity,
      new Date().toISOString(),
    );
  return result.lastInsertRowid as number;
}

/**
 * Comprueba el acceso a las alertas de un paciente: admin siempre, doctor solo si lo tiene
 * asignado y paciente solo las suyas.
 *
 * @param patientId Id del paciente
 * @param user Usuario autenticado
 * @throws AlertError 404 si el paciente no existe, 403 sin permiso
 */
function assertPatientAccess(patientId: number, user: TokenPayload): void {
  const patient = getDb()
    .prepare("SELECT user_id, assigned_doctor_id FROM patients WHERE id = ?")
    .get(patientId) as
    { user_id: number; assigned_doctor_id: number | null } | undefined;

  if (!patient) throw new AlertError(404, "Patient not found");

  const allowed =
    user.role === "admin" ||
    (user.role === "doctor" && patient.assigned_doctor_id === user.userId) ||
    (user.role === "patient" && patient.user_id === user.userId);

  if (!allowed) throw new AlertError(403, "Insufficient permissions");
}

/**
 * Lista las alertas de un paciente, de la más reciente a la más antigua.
 *
 * @param patientId Id del paciente
 * @param user Usuario autenticado
 * @param acknowledged Filtro opcional por estado
 * @returns Alertas
 * @throws AlertError 404 o 403
 */
export function getAlertsByPatient(
  patientId: number,
  user: TokenPayload,
  acknowledged?: boolean,
): Alert[] {
  assertPatientAccess(patientId, user);

  let query = "SELECT * FROM alerts WHERE patient_id = ?";
  const params: unknown[] = [patientId];
  if (acknowledged !== undefined) {
    query += " AND acknowledged = ?";
    params.push(acknowledged ? 1 : 0);
  }
  query += " ORDER BY created_at DESC, id DESC";

  const rows = getDb()
    .prepare(query)
    .all(...params) as AlertRow[];
  return rows.map(toAlert);
}

/**
 * Marca una alerta como reconocida (idempotente).
 *
 * @param alertId Id de la alerta
 * @param user Usuario autenticado
 * @returns Alerta actualizada
 * @throws AlertError 404 si no existe, 403 sin permiso
 */
export function acknowledgeAlert(alertId: number, user: TokenPayload): Alert {
  const db = getDb();
  const row = db.prepare("SELECT * FROM alerts WHERE id = ?").get(alertId) as
    AlertRow | undefined;
  if (!row) throw new AlertError(404, "Alert not found");

  try {
    assertPatientAccess(row.patient_id, user);
  } catch (err) {
    if (err instanceof AlertError && err.status === 404) {
      throw new AlertError(404, "Alert not found");
    }
    throw err;
  }

  db.prepare("UPDATE alerts SET acknowledged = 1 WHERE id = ?").run(alertId);
  return toAlert({ ...row, acknowledged: 1 });
}
