/** @file Tests de generación de alertas. */

import { describe, it, expect } from "vitest";
import { createMetric } from "../src/health-metrics/metrics.service";
import { getAlertsByPatient, acknowledgeAlert } from "../src/alerts/alerts.service";
import { getDb } from "../src/database/connection";
import {
  createTestUser,
  createTestPatient,
  createTestAlert,
  createAlertScenario,
} from "./setup";
import type { TokenPayload } from "../src/auth/auth.types";

const UNITS: Record<string, string> = {
  blood_pressure: "mmHg",
  glucose: "mg/dL",
  weight: "kg",
  heart_rate: "bpm",
  temperature: "°C",
  oxygen_saturation: "%",
};

function setup() {
  const adminId = createTestUser({ email: "a@t.com", password: "x", role: "admin", name: "Admin" });
  const userId = createTestUser({ email: "p@t.com", password: "x", role: "patient", name: "Pac" });
  const patientId = createTestPatient({ userId });
  return { adminId, patientId };
}

function record(patientId: number, recordedBy: number, type: string, value: number, secondary?: number) {
  return createMetric(
    {
      patient_id: patientId,
      metric_type: type as never,
      value,
      secondary_value: secondary,
      unit: UNITS[type],
      recorded_at: "2025-01-01T10:00:00Z",
    },
    recordedBy,
  );
}

function alertsOf(patientId: number) {
  return getDb()
    .prepare("SELECT metric_type, value, severity FROM alerts WHERE patient_id = ? ORDER BY id")
    .all(patientId) as { metric_type: string; value: number; severity: string }[];
}

type Case = [string, number, "none" | "warning" | "critical"];

describe("alertas: sistólica (bordes exactos)", () => {
  const cases: Case[] = [
    ["blood_pressure", 90, "none"],
    ["blood_pressure", 120, "none"],
    ["blood_pressure", 121, "warning"],
    ["blood_pressure", 140, "warning"],
    ["blood_pressure", 141, "critical"],
    ["blood_pressure", 89, "warning"],
    ["blood_pressure", 80, "warning"],
    ["blood_pressure", 79, "critical"],
  ];
  it.each(cases)("%s sistólica %d => %s", (type, value, expected) => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, type, value, 70);
    const rows = alertsOf(patientId);
    if (expected === "none") expect(rows).toEqual([]);
    else expect(rows).toEqual([{ metric_type: "blood_pressure_systolic", value, severity: expected }]);
  });
});

describe("alertas: diastólica (bordes exactos)", () => {
  const cases: [number, "none" | "warning" | "critical"][] = [
    [60, "none"],
    [80, "none"],
    [81, "warning"],
    [90, "warning"],
    [91, "critical"],
    [59, "warning"],
    [50, "warning"],
    [49, "critical"],
  ];
  it.each(cases)("diastólica %d => %s", (value, expected) => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "blood_pressure", 110, value);
    const rows = alertsOf(patientId);
    if (expected === "none") expect(rows).toEqual([]);
    else expect(rows).toEqual([{ metric_type: "blood_pressure_diastolic", value, severity: expected }]);
  });

  it("presión 110/49 crea solo la alerta diastólica critical", () => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "blood_pressure", 110, 49);
    expect(alertsOf(patientId)).toEqual([
      { metric_type: "blood_pressure_diastolic", value: 49, severity: "critical" },
    ]);
  });

  it("presión 150/95 crea una alerta por componente", () => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "blood_pressure", 150, 95);
    expect(alertsOf(patientId)).toEqual([
      { metric_type: "blood_pressure_systolic", value: 150, severity: "critical" },
      { metric_type: "blood_pressure_diastolic", value: 95, severity: "critical" },
    ]);
  });

  it("presión 120/80 no crea alertas", () => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "blood_pressure", 120, 80);
    expect(alertsOf(patientId)).toEqual([]);
  });
});

describe("alertas: glucosa (bordes exactos)", () => {
  const cases: [number, "none" | "warning" | "critical"][] = [
    [100, "none"],
    [101, "warning"],
    [125, "warning"],
    [126, "critical"],
    [70, "none"],
    [69, "warning"],
    [54, "warning"],
    [53, "critical"],
  ];
  it.each(cases)("glucosa %d => %s", (value, expected) => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "glucose", value);
    const rows = alertsOf(patientId);
    if (expected === "none") expect(rows).toEqual([]);
    else expect(rows).toEqual([{ metric_type: "glucose", value, severity: expected }]);
  });
});

describe("alertas: otros tipos según CLAUDE.md", () => {
  const cases: [string, number, "none" | "warning" | "critical"][] = [
    ["heart_rate", 60, "none"],
    ["heart_rate", 100, "none"],
    ["heart_rate", 101, "warning"],
    ["heart_rate", 120, "warning"],
    ["heart_rate", 121, "critical"],
    ["heart_rate", 59, "warning"],
    ["heart_rate", 50, "warning"],
    ["heart_rate", 49, "critical"],
    ["temperature", 36.1, "none"],
    ["temperature", 37.2, "none"],
    ["temperature", 37.3, "warning"],
    ["temperature", 38.0, "warning"],
    ["temperature", 38.1, "critical"],
    ["temperature", 35.5, "warning"],
    ["temperature", 35.4, "critical"],
    ["oxygen_saturation", 100, "none"],
    ["oxygen_saturation", 95, "none"],
    ["oxygen_saturation", 94, "warning"],
    ["oxygen_saturation", 90, "warning"],
    ["oxygen_saturation", 89, "critical"],
  ];
  it.each(cases)("%s %d => %s", (type, value, expected) => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, type, value);
    const rows = alertsOf(patientId);
    if (expected === "none") expect(rows).toEqual([]);
    else expect(rows).toEqual([{ metric_type: type, value, severity: expected }]);
  });

  it.each([0, 30, 70, 150, 300])("peso %d kg nunca genera alerta", (v) => {
    const { adminId, patientId } = setup();
    record(patientId, adminId, "weight", v);
    expect(alertsOf(patientId)).toEqual([]);
  });
});

describe("alertas: transaccionalidad", () => {
  it("si el insert de la métrica falla (patient_id inexistente) no queda alerta ni métrica", () => {
    const { adminId } = setup();
    expect(() => record(9999, adminId, "glucose", 200)).toThrow();
    const db = getDb();
    expect((db.prepare("SELECT COUNT(*) c FROM alerts").get() as { c: number }).c).toBe(0);
    expect((db.prepare("SELECT COUNT(*) c FROM health_metrics").get() as { c: number }).c).toBe(0);
  });

  it("la alerta queda vinculada a la métrica creada y al paciente", () => {
    const { adminId, patientId } = setup();
    const m = record(patientId, adminId, "glucose", 200);
    const row = getDb().prepare("SELECT patient_id, metric_id FROM alerts").get() as {
      patient_id: number;
      metric_id: number;
    };
    expect(row).toEqual({ patient_id: patientId, metric_id: m.id });
  });
});

describe("alertas: servicio getAlertsByPatient / acknowledgeAlert", () => {
  const admin = (id: number): TokenPayload => ({ userId: id, email: "a@t.com", role: "admin", name: "A" });

  it("devuelve la más reciente primero", () => {
    const { adminId, patientId } = setup();
    const old = createTestAlert({ patientId, createdAt: "2025-01-01T00:00:00.000Z" });
    const recent = createTestAlert({ patientId, createdAt: "2025-03-01T00:00:00.000Z" });
    const mid = createTestAlert({ patientId, createdAt: "2025-02-01T00:00:00.000Z" });
    expect(getAlertsByPatient(patientId, admin(adminId)).map((a) => a.id)).toEqual([recent, mid, old]);
  });

  it("filtra por acknowledged true y false", () => {
    const { adminId, patientId } = setup();
    const a = createTestAlert({ patientId, acknowledged: true });
    const b = createTestAlert({ patientId, acknowledged: false });
    expect(getAlertsByPatient(patientId, admin(adminId), true).map((x) => x.id)).toEqual([a]);
    expect(getAlertsByPatient(patientId, admin(adminId), false).map((x) => x.id)).toEqual([b]);
  });

  it("paciente inexistente lanza 404 Patient not found", () => {
    const { adminId } = setup();
    expect(() => getAlertsByPatient(9999, admin(adminId))).toThrow("Patient not found");
  });

  it("acknowledge es idempotente", () => {
    const { adminId, patientId } = setup();
    const id = createTestAlert({ patientId });
    expect(acknowledgeAlert(id, admin(adminId)).acknowledged).toBe(true);
    expect(acknowledgeAlert(id, admin(adminId)).acknowledged).toBe(true);
    expect((getDb().prepare("SELECT acknowledged a FROM alerts WHERE id=?").get(id) as { a: number }).a).toBe(1);
  });

  it("acknowledge de alerta inexistente lanza Alert not found", () => {
    const { adminId } = setup();
    expect(() => acknowledgeAlert(9999, admin(adminId))).toThrow("Alert not found");
  });

  it("escenario compartido: createAlertScenario crea 2 pacientes con doctores distintos", () => {
    const s = createAlertScenario();
    expect(s.patient1).not.toBe(s.patient2);
  });
});
