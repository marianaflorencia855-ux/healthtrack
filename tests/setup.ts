/** @file Configuración común de los tests: base de datos en memoria, limpieza entre tests y helpers. */

import Database from "better-sqlite3";
import { setDb } from "../src/database/connection";
import { runMigrations } from "../src/database/migrations";
import bcrypt from "bcrypt";
import { beforeAll, afterAll, beforeEach } from "vitest";

let testDb: Database.Database;

beforeAll(() => {
  testDb = new Database(":memory:");
  testDb.pragma("journal_mode = WAL");
  testDb.pragma("foreign_keys = ON");
  runMigrations(testDb);
  setDb(testDb);
});

beforeEach(() => {
  testDb.exec(`
    DELETE FROM alerts;
    DELETE FROM audit_log;
    DELETE FROM notifications;
    DELETE FROM health_metrics;
    DELETE FROM appointments;
    DELETE FROM patients;
    DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);
});

afterAll(() => {
  testDb.close();
});

/**
 * Crea un usuario directamente en la base de datos (bcrypt con 1 ronda para ir rápido).
 *
 * @param params Datos del usuario
 * @returns Id creado
 */
export function createTestUser(params: {
  email: string;
  password: string;
  role: "doctor" | "patient" | "admin";
  name: string;
}): number {
  const hash = bcrypt.hashSync(params.password, 1);
  const result = testDb
    .prepare(
      "INSERT INTO users (email, password_hash, role, name) VALUES (?, ?, ?, ?)",
    )
    .run(params.email, hash, params.role, params.name);
  return result.lastInsertRowid as number;
}

/**
 * Crea un paciente directamente en la base de datos.
 *
 * @param params Usuario y doctor asignado
 * @returns Id creado
 */
export function createTestPatient(params: {
  userId: number;
  doctorId?: number;
}): number {
  const result = testDb
    .prepare(
      `
    INSERT INTO patients (user_id, date_of_birth, gender, blood_type, assigned_doctor_id)
    VALUES (?, ?, ?, ?, ?)
  `,
    )
    .run(params.userId, "1985-06-15", "male", "A+", params.doctorId ?? null);
  return result.lastInsertRowid as number;
}

/**
 * Inserta una alerta sin pasar por createMetric.
 *
 * @param params Datos de la alerta
 * @returns Id creado
 */
export function createTestAlert(params: {
  patientId: number;
  metricType?: string;
  value?: number;
  severity?: "warning" | "critical";
  createdAt?: string;
  acknowledged?: boolean;
}): number {
  const result = testDb
    .prepare(
      `INSERT INTO alerts (patient_id, metric_id, metric_type, value, severity, created_at, acknowledged)
       VALUES (?, NULL, ?, ?, ?, ?, ?)`,
    )
    .run(
      params.patientId,
      params.metricType ?? "glucose",
      params.value ?? 130,
      params.severity ?? "critical",
      params.createdAt ?? new Date().toISOString(),
      params.acknowledged ? 1 : 0,
    );
  return result.lastInsertRowid as number;
}

/**
 * Crea un admin, 2 doctores y 2 pacientes, cada uno de un doctor.
 *
 * @returns Ids creados
 */
export function createAlertScenario() {
  const adminId = createTestUser({ email: "admin@t.com", password: "x", role: "admin", name: "Admin" });
  const doctorAId = createTestUser({ email: "da@t.com", password: "x", role: "doctor", name: "Doctor A" });
  const doctorBId = createTestUser({ email: "db@t.com", password: "x", role: "doctor", name: "Doctor B" });
  const userP1 = createTestUser({ email: "p1@t.com", password: "x", role: "patient", name: "Paciente Uno" });
  const userP2 = createTestUser({ email: "p2@t.com", password: "x", role: "patient", name: "Paciente Dos" });
  const patient1 = createTestPatient({ userId: userP1, doctorId: doctorAId });
  const patient2 = createTestPatient({ userId: userP2, doctorId: doctorBId });
  return { adminId, doctorAId, doctorBId, userP1, userP2, patient1, patient2 };
}

/**
 * Levanta la app Express en un puerto libre.
 *
 * @param app Aplicación a servir
 * @returns URL base y función para cerrar el servidor
 */
export async function startTestServer(
  app: import("express").Express,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = await new Promise<import("http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as import("net").AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
