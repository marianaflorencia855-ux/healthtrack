/** @file Tests de la validación de pacientes. */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import {
  validatePhone,
  validateCreatePatient,
  validateUpdatePatient,
} from "../src/patients/patients.validation";
import { createPatient, updatePatient } from "../src/patients/patients.service";
import patientsRouter from "../src/patients/patients.routes";
import { config } from "../src/config";
import { getDb } from "../src/database/connection";
import { createTestUser, createTestPatient, startTestServer } from "./setup";
import type { Role } from "../src/auth/auth.types";

const MSG = "Invalid emergency_phone format";

const baseCreate = () => ({ user_id: 1, date_of_birth: "1990-01-15" });

describe("validatePhone", () => {
  describe("valores válidos", () => {
    it.each([
      ["+34 612 345 678"],
      ["612345678"],
      ["(555) 123-4567"],
      ["555.123.4567"],
      ["+1 (555) 123-4567"],
      ["  612345678  "],
    ])("acepta %j", (value) => {
      expect(validatePhone(value)).toBeNull();
    });

    it("acepta undefined", () => {
      expect(validatePhone(undefined)).toBeNull();
    });

    it("acepta null", () => {
      expect(validatePhone(null)).toBeNull();
    });
  });

  describe("bordes de longitud en dígitos", () => {
    it("rechaza 6 dígitos", () => {
      expect(validatePhone("123456")).toBe(MSG);
    });
    it("acepta 7 dígitos", () => {
      expect(validatePhone("1234567")).toBeNull();
    });
    it("acepta 15 dígitos", () => {
      expect(validatePhone("123456789012345")).toBeNull();
    });
    it("rechaza 16 dígitos", () => {
      expect(validatePhone("1234567890123456")).toBe(MSG);
    });
    it("cuenta solo dígitos, no separadores ni el +", () => {
      expect(validatePhone("+1-2-3-4-5-6")).toBe(MSG);
      expect(validatePhone("+1-2-3-4-5-6-7")).toBeNull();
      expect(validatePhone("+12 345 678 901 2345")).toBeNull();
      expect(validatePhone("+12 345 678 901 23456")).toBe(MSG);
    });
  });

  describe("valores inválidos", () => {
    it.each([
      ["abc"],
      ["+34+612345678"],
      ["612-345-67a"],
      ["612345+678"],
      ["(+34) 612345678"],
      ["+"],
      ["612#345678"],
      ["612345678 ext 1"],
    ])("rechaza el string %j", (value) => {
      expect(validatePhone(value)).toBe(MSG);
    });

    it.each([[""], ["   "], ["\t\n"]])(
      "rechaza vacío o solo espacios %j",
      (value) => {
        expect(validatePhone(value)).toBe(MSG);
      },
    );

    it("rechaza un número", () => {
      expect(validatePhone(123456789)).toBe(MSG);
    });
    it("rechaza un objeto", () => {
      expect(validatePhone({ phone: "612345678" })).toBe(MSG);
    });
    it("rechaza un array", () => {
      expect(validatePhone(["612345678"])).toBe(MSG);
    });
    it("rechaza un booleano", () => {
      expect(validatePhone(true)).toBe(MSG);
    });
  });
});

describe("validateCreatePatient con emergency_phone", () => {
  it("acepta body sin emergency_phone", () => {
    expect(validateCreatePatient(baseCreate())).toBeNull();
  });
  it("acepta emergency_phone null", () => {
    expect(
      validateCreatePatient({ ...baseCreate(), emergency_phone: null }),
    ).toBeNull();
  });
  it("acepta emergency_phone válido", () => {
    expect(
      validateCreatePatient({
        ...baseCreate(),
        emergency_phone: "+34 612 345 678",
      }),
    ).toBeNull();
  });
  it.each([
    ["abc"],
    [""],
    ["   "],
    ["123456"],
    ["1234567890123456"],
    [123456789],
    [{}],
  ])("rechaza emergency_phone inválido %j", (phone) => {
    expect(
      validateCreatePatient({ ...baseCreate(), emergency_phone: phone }),
    ).toBe(MSG);
  });
  it("sigue rechazando por otros campos aunque el teléfono sea válido", () => {
    expect(
      validateCreatePatient({
        date_of_birth: "1990-01-15",
        emergency_phone: "612345678",
      }),
    ).toBe("user_id is required");
  });
});

describe("validateUpdatePatient con emergency_phone", () => {
  it("acepta body sin emergency_phone", () => {
    expect(validateUpdatePatient({ gender: "male" })).toBeNull();
  });
  it("acepta emergency_phone null", () => {
    expect(validateUpdatePatient({ emergency_phone: null })).toBeNull();
  });
  it("acepta emergency_phone válido", () => {
    expect(
      validateUpdatePatient({ emergency_phone: "+34 612 345 678" }),
    ).toBeNull();
  });
  it.each([
    ["abc"],
    [""],
    ["   "],
    ["123456"],
    ["1234567890123456"],
    ["+34+612345678"],
    [123456789],
    [{}],
  ])("rechaza emergency_phone inválido %j", (phone) => {
    expect(validateUpdatePatient({ emergency_phone: phone })).toBe(MSG);
  });
});

describe("Persistencia de emergency_phone en el servicio", () => {
  it("createPatient guarda un teléfono válido en la fila", () => {
    const userId = createTestUser({
      email: "p@test.com",
      password: "pass",
      role: "patient",
      name: "P",
    });
    const patient = createPatient({
      user_id: userId,
      date_of_birth: "1990-01-15",
      emergency_phone: "+34 612 345 678",
    });
    const row = getDb()
      .prepare("SELECT emergency_phone FROM patients WHERE id = ?")
      .get(patient.id) as any;
    expect(row.emergency_phone).toBe("+34 612 345 678");
  });

  it("updatePatient guarda un teléfono válido en la fila", () => {
    const userId = createTestUser({
      email: "p@test.com",
      password: "pass",
      role: "patient",
      name: "P",
    });
    const patientId = createTestPatient({ userId });
    updatePatient(patientId, { emergency_phone: "(555) 123-4567" });
    const row = getDb()
      .prepare("SELECT emergency_phone FROM patients WHERE id = ?")
      .get(patientId) as any;
    expect(row.emergency_phone).toBe("(555) 123-4567");
  });
});

describe("HTTP /api/patients con emergency_phone", () => {
  let baseUrl: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/patients", patientsRouter);
    ({ baseUrl, close } = await startTestServer(app));
  });
  afterAll(async () => {
    await close();
  });

  const tokenFor = (role: Role, userId = 999) =>
    jwt.sign(
      { userId, email: `${role}@test.com`, role, name: role },
      config.jwtSecret,
      { expiresIn: "1h" },
    );

  const call = (
    method: string,
    path: string,
    role: Role,
    body: unknown,
    userId?: number,
  ) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenFor(role, userId)}`,
      },
      body: JSON.stringify(body),
    });

  function setup() {
    const adminId = createTestUser({
      email: "a@test.com",
      password: "pass",
      role: "admin",
      name: "A",
    });
    const userId = createTestUser({
      email: "p@test.com",
      password: "pass",
      role: "patient",
      name: "P",
    });
    const patientId = createTestPatient({ userId });
    return { adminId, userId, patientId };
  }

  it.each<Role>(["admin", "doctor"])(
    "POST con teléfono inválido devuelve 400 y {error} para %s",
    async (role) => {
      const { adminId, userId } = setup();
      const res = await call(
        "POST",
        "/api/patients",
        role,
        {
          user_id: userId,
          date_of_birth: "1990-01-15",
          emergency_phone: "abc",
        },
        adminId,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: MSG });
    },
  );

  it("POST con teléfono válido devuelve 201 y persiste el teléfono", async () => {
    const { adminId } = setup();
    const newUser = createTestUser({
      email: "n@test.com",
      password: "pass",
      role: "patient",
      name: "N",
    });
    const res = await call(
      "POST",
      "/api/patients",
      "admin",
      {
        user_id: newUser,
        date_of_birth: "1990-01-15",
        emergency_phone: "+34 612 345 678",
      },
      adminId,
    );
    expect(res.status).toBe(201);
    const row = getDb()
      .prepare("SELECT emergency_phone FROM patients WHERE user_id = ?")
      .get(newUser) as any;
    expect(row.emergency_phone).toBe("+34 612 345 678");
  });

  it.each<Role>(["admin", "doctor"])(
    "PUT con teléfono inválido devuelve 400 y no modifica la fila para %s",
    async (role) => {
      const { adminId, patientId } = setup();
      const res = await call(
        "PUT",
        `/api/patients/${patientId}`,
        role,
        { emergency_phone: "612-345-67a" },
        adminId,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: MSG });
      const row = getDb()
        .prepare("SELECT emergency_phone FROM patients WHERE id = ?")
        .get(patientId) as any;
      expect(row.emergency_phone).toBeNull();
    },
  );

  it("PUT con teléfono válido devuelve 200 y persiste", async () => {
    const { adminId, patientId } = setup();
    const res = await call(
      "PUT",
      `/api/patients/${patientId}`,
      "admin",
      { emergency_phone: "+34 612 345 678" },
      adminId,
    );
    expect(res.status).toBe(200);
    const row = getDb()
      .prepare("SELECT emergency_phone FROM patients WHERE id = ?")
      .get(patientId) as any;
    expect(row.emergency_phone).toBe("+34 612 345 678");
  });

  it("rol patient recibe 403 en POST aunque el teléfono sea inválido", async () => {
    const { userId } = setup();
    const res = await call(
      "POST",
      "/api/patients",
      "patient",
      { user_id: userId, date_of_birth: "1990-01-15", emergency_phone: "abc" },
      userId,
    );
    expect(res.status).toBe(403);
  });

  it("rol patient recibe 403 en PUT y no modifica el teléfono", async () => {
    const { userId, patientId } = setup();
    const res = await call(
      "PUT",
      `/api/patients/${patientId}`,
      "patient",
      { emergency_phone: "612345678" },
      userId,
    );
    expect(res.status).toBe(403);
    const row = getDb()
      .prepare("SELECT emergency_phone FROM patients WHERE id = ?")
      .get(patientId) as any;
    expect(row.emergency_phone).toBeNull();
  });
});
