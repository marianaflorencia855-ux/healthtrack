/** @file Tests de control de acceso a las alertas. */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import alertsRouter from "../src/alerts/alerts.routes";
import metricsRouter from "../src/health-metrics/metrics.routes";
import { config } from "../src/config";
import { getDb } from "../src/database/connection";
import { createTestUser, createTestPatient, createTestAlert, createAlertScenario, startTestServer } from "./setup";
import type { Role } from "../src/auth/auth.types";

let baseUrl: string;
let close: () => Promise<void>;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/alerts", alertsRouter);
  app.use("/api/metrics", metricsRouter);
  ({ baseUrl, close } = await startTestServer(app));
});
afterAll(async () => {
  await close();
});

function token(userId: number, role: Role, name = "U") {
  return jwt.sign({ userId, email: `${userId}@t.com`, role, name }, config.jwtSecret, { expiresIn: "1h" });
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const get = (path: string, t?: string) => fetch(`${baseUrl}${path}`, { headers: t ? auth(t) : {} });
const patch = (path: string, t?: string) => fetch(`${baseUrl}${path}`, { method: "PATCH", headers: t ? auth(t) : {} });
const ackOf = (id: number) =>
  (getDb().prepare("SELECT acknowledged a FROM alerts WHERE id=?").get(id) as { a: number }).a;

function scenario() {
  const s = createAlertScenario();
  const alert1 = createTestAlert({ patientId: s.patient1, metricType: "glucose", value: 111 });
  const alert2 = createTestAlert({ patientId: s.patient2, metricType: "glucose", value: 222 });
  return { ...s, alert1, alert2 };
}

describe("GET /api/alerts/:patientId autenticación", () => {
  it("sin token responde 401", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient1}`);
    expect(r.status).toBe(401);
  });
  it("token inválido responde 401", async () => {
    const s = scenario();
    expect((await get(`/api/alerts/${s.patient1}`, "basura")).status).toBe(401);
  });
  it("token firmado con otro secreto responde 401", async () => {
    const s = scenario();
    const bad = jwt.sign({ userId: s.adminId, email: "a", role: "admin", name: "A" }, "otro-secreto");
    expect((await get(`/api/alerts/${s.patient1}`, bad)).status).toBe(401);
  });
  it("PATCH sin token 401 y no cambia la fila", async () => {
    const s = scenario();
    expect((await patch(`/api/alerts/${s.alert1}/acknowledge`)).status).toBe(401);
    expect((await patch(`/api/alerts/${s.alert1}/acknowledge`, "basura")).status).toBe(401);
    expect(ackOf(s.alert1)).toBe(0);
  });
});

describe("GET /api/alerts/:patientId autorización", () => {
  it("admin ve las alertas de cualquier paciente", async () => {
    const s = scenario();
    const t = token(s.adminId, "admin");
    for (const [pid, aid] of [[s.patient1, s.alert1], [s.patient2, s.alert2]]) {
      const r = await get(`/api/alerts/${pid}`, t);
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.count).toBe(1);
      expect(body.data.map((a: { id: number }) => a.id)).toEqual([aid]);
    }
  });

  it("doctor asignado ve las alertas de su paciente, solo las de ese paciente", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient1}`, token(s.doctorAId, "doctor"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ id: s.alert1, patientId: s.patient1, value: 111 });
  });

  it("doctor recibe 403 con paciente de otro doctor y sin datos del otro paciente", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient2}`, token(s.doctorAId, "doctor"));
    expect(r.status).toBe(403);
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({ error: "Insufficient permissions" });
    expect(text).not.toContain("222");
    expect(text).not.toContain("Paciente Dos");
  });

  it("doctor sin pacientes asignados recibe 403", async () => {
    const s = scenario();
    const other = createTestUser({ email: "dc@t.com", password: "x", role: "doctor", name: "C" });
    expect((await get(`/api/alerts/${s.patient1}`, token(other, "doctor"))).status).toBe(403);
  });

  it("paciente ve solo las suyas", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient1}`, token(s.userP1, "patient"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.data.map((a: { id: number }) => a.id)).toEqual([s.alert1]);
  });

  it("paciente recibe 403 con las alertas de otro paciente, sin filtrar datos", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient2}`, token(s.userP1, "patient"));
    expect(r.status).toBe(403);
    const text = await r.text();
    expect(text).not.toContain("222");
    expect(JSON.parse(text).data).toBeUndefined();
  });

  it("paciente sin doctor asignado ve sus propias alertas", async () => {
    const u = createTestUser({ email: "solo@t.com", password: "x", role: "patient", name: "Solo" });
    const p = createTestPatient({ userId: u });
    const a = createTestAlert({ patientId: p });
    const r = await get(`/api/alerts/${p}`, token(u, "patient"));
    expect(r.status).toBe(200);
    expect((await r.json()).data[0].id).toBe(a);
  });
});

describe("GET /api/alerts/:patientId contrato", () => {
  it("devuelve { data, count } con la más reciente primero", async () => {
    const s = scenario();
    const older = createTestAlert({ patientId: s.patient1, createdAt: "2020-01-01T00:00:00.000Z" });
    const newer = createTestAlert({ patientId: s.patient1, createdAt: "2030-01-01T00:00:00.000Z" });
    const r = await get(`/api/alerts/${s.patient1}`, token(s.adminId, "admin"));
    const body = await r.json();
    expect(body.count).toBe(3);
    expect(body.data[0].id).toBe(newer);
    expect(body.data[2].id).toBe(older);
  });

  it("filtro acknowledged=true|false", async () => {
    const s = scenario();
    const acked = createTestAlert({ patientId: s.patient1, acknowledged: true });
    const t = token(s.adminId, "admin");
    const yes = await (await get(`/api/alerts/${s.patient1}?acknowledged=true`, t)).json();
    const no = await (await get(`/api/alerts/${s.patient1}?acknowledged=false`, t)).json();
    expect(yes.data.map((a: { id: number }) => a.id)).toEqual([acked]);
    expect(no.data.map((a: { id: number }) => a.id)).toEqual([s.alert1]);
    expect(yes.count).toBe(1);
  });

  it.each(["yes", "1", "TRUE", ""])("acknowledged=%j responde 400", async (v) => {
    const s = scenario();
    const r = await get(`/api/alerts/${s.patient1}?acknowledged=${v}`, token(s.adminId, "admin"));
    expect(r.status).toBe(400);
  });

  it.each(["abc", "0", "-1", "1.5", "1e2"])("id de paciente %j responde 400 Invalid patient id", async (id) => {
    const s = scenario();
    const r = await get(`/api/alerts/${id}`, token(s.adminId, "admin"));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "Invalid patient id" });
  });

  it("paciente inexistente responde 404 Patient not found", async () => {
    const s = scenario();
    const r = await get(`/api/alerts/9999`, token(s.adminId, "admin"));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "Patient not found" });
  });

  it("paciente sin alertas devuelve lista vacía", async () => {
    const s = createAlertScenario();
    const body = await (await get(`/api/alerts/${s.patient1}`, token(s.adminId, "admin"))).json();
    expect(body).toEqual({ data: [], count: 0 });
  });
});

describe("PATCH /api/alerts/:id/acknowledge", () => {
  it("admin reconoce cualquier alerta y devuelve { data } con acknowledged true", async () => {
    const s = scenario();
    const r = await patch(`/api/alerts/${s.alert2}/acknowledge`, token(s.adminId, "admin"));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.data).toMatchObject({ id: s.alert2, acknowledged: true });
    expect(ackOf(s.alert2)).toBe(1);
  });

  it("es idempotente", async () => {
    const s = scenario();
    const t = token(s.adminId, "admin");
    expect((await patch(`/api/alerts/${s.alert1}/acknowledge`, t)).status).toBe(200);
    const r = await patch(`/api/alerts/${s.alert1}/acknowledge`, t);
    expect(r.status).toBe(200);
    expect((await r.json()).data.acknowledged).toBe(true);
  });

  it("doctor asignado y paciente dueño pueden reconocer", async () => {
    const s = scenario();
    expect((await patch(`/api/alerts/${s.alert1}/acknowledge`, token(s.doctorAId, "doctor"))).status).toBe(200);
    expect((await patch(`/api/alerts/${s.alert2}/acknowledge`, token(s.userP2, "patient"))).status).toBe(200);
    expect(ackOf(s.alert1)).toBe(1);
    expect(ackOf(s.alert2)).toBe(1);
  });

  it("doctor de otro paciente recibe 403 y la fila no cambia", async () => {
    const s = scenario();
    const r = await patch(`/api/alerts/${s.alert2}/acknowledge`, token(s.doctorAId, "doctor"));
    expect(r.status).toBe(403);
    expect(ackOf(s.alert2)).toBe(0);
    expect(await r.text()).not.toContain("222");
  });

  it("paciente sobre alerta de otro paciente recibe 403 y la fila no cambia", async () => {
    const s = scenario();
    const r = await patch(`/api/alerts/${s.alert2}/acknowledge`, token(s.userP1, "patient"));
    expect(r.status).toBe(403);
    expect(ackOf(s.alert2)).toBe(0);
  });

  it.each(["abc", "0", "-3", "2.5"])("id %j responde 400 Invalid alert id", async (id) => {
    const s = scenario();
    const r = await patch(`/api/alerts/${id}/acknowledge`, token(s.adminId, "admin"));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "Invalid alert id" });
  });

  it("alerta inexistente responde 404 Alert not found", async () => {
    const s = scenario();
    const r = await patch(`/api/alerts/9999/acknowledge`, token(s.adminId, "admin"));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "Alert not found" });
  });
});

describe("POST /api/metrics crea alertas (HTTP)", () => {
  const post = (body: unknown, t: string) =>
    fetch(`${baseUrl}/api/metrics`, {
      method: "POST",
      headers: { ...auth(t), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const alertCount = () => (getDb().prepare("SELECT COUNT(*) c FROM alerts").get() as { c: number }).c;
  const base = (pid: number) => ({ patient_id: pid, metric_type: "glucose", unit: "mg/dL", recorded_at: "2025-01-01T10:00:00Z" });

  it("métrica fuera de rango responde 201 y crea la alerta visible por GET", async () => {
    const s = createAlertScenario();
    const t = token(s.adminId, "admin");
    expect((await post({ ...base(s.patient1), value: 130 }, t)).status).toBe(201);
    const body = await (await get(`/api/alerts/${s.patient1}`, t)).json();
    expect(body.count).toBe(1);
    expect(body.data[0]).toMatchObject({ metricType: "glucose", value: 130, severity: "critical", acknowledged: false });
  });

  it.each([["", "''"], ["abc", "texto"], [true, "booleano"], [false, "booleano false"], [null, "null"], ["NaN", "'NaN'"], [[], "array"]])(
    "value %j (%s) responde 400 y no crea alerta",
    async (value) => {
      const s = createAlertScenario();
      const r = await post({ ...base(s.patient1), value }, token(s.adminId, "admin"));
      expect(r.status).toBe(400);
      expect(alertCount()).toBe(0);
    },
  );

  it("secondary_value no numérico en presión responde 400 y no crea alerta", async () => {
    const s = createAlertScenario();
    const r = await post(
      { patient_id: s.patient1, metric_type: "blood_pressure", unit: "mmHg", recorded_at: "2025-01-01T10:00:00Z", value: 150, secondary_value: "abc" },
      token(s.adminId, "admin"),
    );
    expect(r.status).toBe(400);
    expect(alertCount()).toBe(0);
  });

  it("patient_id inexistente no deja alertas huérfanas", async () => {
    const s = createAlertScenario();
    const r = await post({ ...base(9999), value: 200 }, token(s.adminId, "admin"));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(alertCount()).toBe(0);
  });

  it("valor normal no crea alerta", async () => {
    const s = createAlertScenario();
    expect((await post({ ...base(s.patient1), value: 90 }, token(s.adminId, "admin"))).status).toBe(201);
    expect(alertCount()).toBe(0);
  });
});
