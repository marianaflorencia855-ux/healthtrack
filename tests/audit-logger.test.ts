/** @file Tests del middleware de auditoría y la redacción de datos sensibles. */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import { auditLogger, redactSensitive } from "../src/middleware/audit-logger";
import { getDb } from "../src/database/connection";
import { startTestServer } from "./setup";

interface AuditRow {
  id: number;
  user_id: number | null;
  action: string;
  resource: string;
  resource_id: number | null;
  details: string;
  ip_address: string | null;
  created_at: string;
}

function auditRows(): AuditRow[] {
  return getDb()
    .prepare("SELECT * FROM audit_log ORDER BY id")
    .all() as AuditRow[];
}

const SECRET = "S3cr3t-Value!";

describe("redactSensitive", () => {
  it.each([
    "password",
    "password_hash",
    "passwordhash",
    "current_password",
    "new_password",
    "token",
    "authorization",
    "secret",
  ])("redacta la clave %s", (key) => {
    expect(redactSensitive({ [key]: SECRET, other: "visible" })).toEqual({
      [key]: "[REDACTED]",
      other: "visible",
    });
  });

  it.each([
    "PASSWORD",
    "Password",
    "passWord",
    "Password_Hash",
    "PasswordHash",
    "NEW_PASSWORD",
    "Token",
    "Authorization",
    "SECRET",
  ])(
    "redacta %s sin distinguir mayúsculas y conserva el nombre original de la clave",
    (key) => {
      expect(redactSensitive({ [key]: SECRET })).toEqual({
        [key]: "[REDACTED]",
      });
    },
  );

  it("redacta en objetos anidados a varios niveles", () => {
    const input = {
      a: { b: { c: { password: SECRET, d: { token: SECRET, keep: "x" } } } },
    };

    expect(redactSensitive(input)).toEqual({
      a: {
        b: {
          c: { password: "[REDACTED]", d: { token: "[REDACTED]", keep: "x" } },
        },
      },
    });
  });

  it("redacta dentro de arrays, arrays anidados y un array como raíz", () => {
    const input = [
      { password: SECRET },
      [{ secret: SECRET, n: 1 }],
      "texto",
      3,
    ];

    expect(redactSensitive(input)).toEqual([
      { password: "[REDACTED]" },
      [{ secret: "[REDACTED]", n: 1 }],
      "texto",
      3,
    ]);
  });

  it("redacta el valor completo aunque sea un objeto, un array, un número o null", () => {
    const input = {
      password: { value: SECRET, hint: SECRET },
      token: [SECRET, SECRET],
      secret: 123456,
      authorization: null,
    };

    const result = redactSensitive(input);

    expect(result).toEqual({
      password: "[REDACTED]",
      token: "[REDACTED]",
      secret: "[REDACTED]",
      authorization: "[REDACTED]",
    });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it("conserva sin cambios los valores no sensibles de cualquier tipo", () => {
    const input = {
      email: "a@b.com",
      age: 42,
      active: false,
      notes: null,
      tags: ["a", "b"],
      empty: {},
      zero: 0,
      text: "",
    };

    expect(redactSensitive(input)).toEqual(input);
  });

  it("no modifica el objeto original", () => {
    const input = {
      password: SECRET,
      nested: { token: SECRET },
      list: [{ secret: SECRET }],
    };
    const snapshot = JSON.parse(JSON.stringify(input));

    redactSensitive(input);

    expect(input).toEqual(snapshot);
  });

  it.each([
    ["un número", 42],
    ["cero", 0],
    ["un booleano", true],
    ["una cadena vacía", ""],
    ["null", null],
    ["undefined", undefined],
  ])("devuelve tal cual %s", (_label, value) => {
    expect(redactSensitive(value)).toBe(value);
  });

  it("devuelve vacíos un objeto y un array vacíos", () => {
    expect(redactSensitive({})).toEqual({});
    expect(redactSensitive([])).toEqual([]);
  });

  it('no redacta una clave no sensible solo porque su valor mencione "password"', () => {
    expect(redactSensitive({ reason: "olvidé mi password" })).toEqual({
      reason: "olvidé mi password",
    });
  });

  it("redacta una clave sensible llamada __proto__ anidada sin contaminar el prototipo", () => {
    const input = JSON.parse('{"__proto__": {"password": "x"}, "name": "n"}');

    const result = redactSensitive(input) as Record<string, unknown>;

    expect(JSON.stringify(result)).not.toContain('"x"');
    expect(({} as Record<string, unknown>).password).toBeUndefined();
  });

  it.each([
    "newPassword",
    "currentPassword",
    "oldPassword",
    "old_password",
    "confirmPassword",
    "password_confirmation",
    "new-password",
    "passwd",
    "pwd",
    "access_token",
    "accessToken",
    "refresh_token",
    "refreshToken",
    "id_token",
    "api_key",
    "apiKey",
    "client_secret",
    "jwt",
  ])("redacta la variante de credencial %s", (key) => {
    const result = redactSensitive({ [key]: SECRET });

    expect(JSON.stringify(result)).not.toContain(SECRET);
  });
});

describe("auditLogger", () => {
  let baseUrl: string;
  let close: () => Promise<void>;

  function fakeAuth(req: Request, _res: Response, next: NextFunction) {
    const id = req.headers["x-test-user"];
    if (typeof id === "string") {
      req.user = {
        userId: Number(id),
        email: "u@test.com",
        role: "doctor",
        name: "U",
      };
    }
    next();
  }

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use(auditLogger);
    app.use(fakeAuth);

    app.all("/status/:code", (req, res) => {
      res.status(Number(req.params.code)).json({ data: req.body });
    });
    app.all("/patients", (req, res) => {
      res.status(req.method === "POST" ? 201 : 200).json({ data: req.body });
    });
    app.all("/patients/:id", (_req, res) => {
      res.json({ message: "ok" });
    });
    app.all("/patients/:id/metrics/:metricId", (_req, res) => {
      res.json({ message: "ok" });
    });
    app.post("/send-object", (_req, res) => {
      res.send({ message: "ok" });
    });
    app.post("/two-step", (_req, res) => {
      res.status(201);
      res.json({ message: "ok" });
    });
    app.post("/", (_req, res) => {
      res.json({ message: "ok" });
    });

    const router = express.Router();
    router.post("/", (_req, res) => {
      res.status(201).json({ data: { id: 1 } });
    });
    router.put("/:id", (_req, res) => {
      res.json({ data: { id: 5 } });
    });
    router.delete("/:id", (_req, res) => {
      res.json({ message: "Patient deleted" });
    });
    app.use("/api/patients", router);

    ({ baseUrl, close } = await startTestServer(app));
  });

  afterAll(() => close());

  function call(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  describe("qué peticiones registra", () => {
    it.each(["POST", "PUT", "PATCH", "DELETE"])(
      "registra un %s exitoso con el método como action",
      async (method) => {
        const res = await call(method, "/patients/5", { a: 1 });

        expect(res.status).toBe(200);
        const rows = auditRows();
        expect(rows).toHaveLength(1);
        expect(rows[0].action).toBe(method);
      },
    );

    it.each(["GET", "HEAD", "OPTIONS"])("no registra un %s", async (method) => {
      const res = await call(method, "/patients/5");

      expect(res.status).toBe(200);
      expect(auditRows()).toHaveLength(0);
    });

    it.each([200, 201, 202, 299, 302, 399])(
      "registra una mutación que responde %i",
      async (code) => {
        await call("POST", `/status/${code}`, { a: 1 });

        expect(auditRows()).toHaveLength(1);
      },
    );

    it.each([400, 401, 403, 404, 409, 422, 429, 500, 503])(
      "no registra una mutación que responde %i",
      async (code) => {
        const res = await call("POST", `/status/${code}`, { password: SECRET });

        expect(res.status).toBe(code);
        expect(auditRows()).toHaveLength(0);
      },
    );

    it("usa el código de estado fijado antes de llamar a res.json", async () => {
      await call("POST", "/two-step", { a: 1 });

      expect(auditRows()).toHaveLength(1);
    });

    it("registra una sola fila por petición, también con res.send(objeto)", async () => {
      await call("POST", "/send-object", { a: 1 });

      expect(auditRows()).toHaveLength(1);
    });

    it("registra una fila por cada petición", async () => {
      await call("POST", "/patients", { n: 1 });
      await call("PUT", "/patients/1", { n: 2 });
      await call("DELETE", "/patients/1");

      expect(auditRows().map((r) => r.action)).toEqual([
        "POST",
        "PUT",
        "DELETE",
      ]);
    });

    it("no altera la respuesta que recibe el cliente", async () => {
      const res = await call("POST", "/patients", {
        name: "Ana",
        password: SECRET,
      });

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        data: { name: "Ana", password: SECRET },
      });
    });
  });

  describe("qué guarda en cada columna", () => {
    it("user_id es el id del usuario autenticado por un middleware posterior", async () => {
      await call("POST", "/patients", { a: 1 }, { "X-Test-User": "42" });

      expect(auditRows()[0].user_id).toBe(42);
    });

    it("user_id es null en una petición anónima", async () => {
      await call("POST", "/patients", { a: 1 });

      expect(auditRows()[0].user_id).toBeNull();
    });

    it("resource es el primer segmento de la ruta y resource_id null si no hay id", async () => {
      await call("POST", "/patients", { a: 1 });

      expect(auditRows()[0]).toMatchObject({
        resource: "patients",
        resource_id: null,
      });
    });

    it("resource_id es el segundo segmento cuando es numérico", async () => {
      await call("PUT", "/patients/17", { a: 1 });

      expect(auditRows()[0]).toMatchObject({
        resource: "patients",
        resource_id: 17,
      });
    });

    it("resource_id sigue siendo el id del recurso principal en rutas anidadas", async () => {
      await call("DELETE", "/patients/17/metrics/99");

      expect(auditRows()[0]).toMatchObject({
        resource: "patients",
        resource_id: 17,
      });
    });

    it("resource_id es null cuando el segundo segmento no es numérico", async () => {
      await call("PUT", "/patients/abc", { a: 1 });

      expect(auditRows()[0]).toMatchObject({
        resource: "patients",
        resource_id: null,
      });
    });

    it('resource es "unknown" en la ruta raíz', async () => {
      await call("POST", "/", { a: 1 });

      expect(auditRows()[0]).toMatchObject({
        resource: "unknown",
        resource_id: null,
      });
    });

    it("details es JSON con la ruta y el body recibido", async () => {
      await call("POST", "/patients", { name: "Ana", age: 30, tags: ["a"] });

      expect(JSON.parse(auditRows()[0].details)).toEqual({
        path: "/patients",
        body: { name: "Ana", age: 30, tags: ["a"] },
      });
    });

    it("details no incluye la query string", async () => {
      await call("POST", `/patients?token=${SECRET}&password=${SECRET}`, {
        a: 1,
      });

      const { details } = auditRows()[0];
      expect(details).not.toContain(SECRET);
      expect(JSON.parse(details).path).toBe("/patients");
    });

    it("details guarda un body vacío en una mutación sin body", async () => {
      await call("DELETE", "/patients/3");

      expect(JSON.parse(auditRows()[0].details)).toEqual({
        path: "/patients/3",
        body: {},
      });
    });

    it("ip_address guarda la IP del cliente", async () => {
      await call("POST", "/patients", { a: 1 });

      expect(auditRows()[0].ip_address).toMatch(/^(::ffff:)?127\.0\.0\.1$/);
    });

    it("created_at se rellena con la fecha actual en UTC", async () => {
      await call("POST", "/patients", { a: 1 });

      const created = new Date(
        `${auditRows()[0].created_at.replace(" ", "T")}Z`,
      ).getTime();
      expect(Math.abs(Date.now() - created)).toBeLessThan(60_000);
    });

    it("no guarda en ninguna columna las credenciales del body ni la cabecera Authorization", async () => {
      await call(
        "POST",
        "/patients",
        {
          password: SECRET,
          profile: { new_password: SECRET, token: SECRET },
          list: [{ secret: SECRET }],
        },
        { Authorization: `Bearer ${SECRET}` },
      );

      const rows = auditRows();
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows[0])).not.toContain(SECRET);
      expect(JSON.parse(rows[0].details).body).toEqual({
        password: "[REDACTED]",
        profile: { new_password: "[REDACTED]", token: "[REDACTED]" },
        list: [{ secret: "[REDACTED]" }],
      });
    });

    it("redacta credenciales cuando el body es un array", async () => {
      await call("POST", "/patients", [
        { password: SECRET, name: "a" },
        { token: SECRET },
      ]);

      const { details } = auditRows()[0];
      expect(details).not.toContain(SECRET);
      expect(JSON.parse(details).body).toEqual([
        { password: "[REDACTED]", name: "a" },
        { token: "[REDACTED]" },
      ]);
    });
  });

  describe("montado como en src/index.ts (routers con prefijo /api/<recurso>)", () => {
    it("POST /api/patients registra el recurso patients y la ruta completa", async () => {
      await call("POST", "/api/patients", { a: 1 });

      const row = auditRows()[0];
      expect(row).toMatchObject({
        action: "POST",
        resource: "patients",
        resource_id: null,
      });
      expect(JSON.parse(row.details).path).toBe("/api/patients");
    });

    it.each(["PUT", "DELETE"])(
      "%s /api/patients/5 registra el recurso patients con resource_id 5",
      async (method) => {
        await call(
          method,
          "/api/patients/5",
          method === "PUT" ? { a: 1 } : undefined,
        );

        const row = auditRows()[0];
        expect(row).toMatchObject({
          action: method,
          resource: "patients",
          resource_id: 5,
        });
        expect(JSON.parse(row.details).path).toBe("/api/patients/5");
      },
    );
  });

  describe("robustez", () => {
    it("si falla la escritura del audit log la respuesta al cliente no se interrumpe", async () => {
      const db = getDb();
      db.exec("ALTER TABLE audit_log RENAME TO audit_log_tmp");
      try {
        const res = await call("POST", "/patients", { name: "Ana" });

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual({ data: { name: "Ana" } });
      } finally {
        db.exec("ALTER TABLE audit_log_tmp RENAME TO audit_log");
      }
    });

    it("una mutación con un body muy anidado también queda registrada", async () => {
      const depth = 20_000;
      const raw = `{"name":"Ana","x":${"[".repeat(depth)}${"]".repeat(depth)}}`;

      const res = await fetch(`${baseUrl}/patients/5`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: raw,
      });

      expect(res.status).toBe(200);
      const rows = auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: "PUT",
        resource: "patients",
        resource_id: 5,
      });
    });
  });
});
