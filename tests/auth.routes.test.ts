/** @file Tests de las rutas de registro e inicio de sesión, incluidos los intentos de saltarse el control de rol. */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import type { Server } from "http";
import type { AddressInfo } from "net";
import authRoutes from "../src/auth/auth.routes";
import { auditLogger, redactSensitive } from "../src/middleware/audit-logger";
import { loginUser, verifyToken } from "../src/auth/auth.service";
import { config } from "../src/config";
import { getDb } from "../src/database/connection";
import { createTestUser } from "./setup";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(auditLogger);
  app.use("/api/auth", authRoutes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

function post(path: string, body: unknown, token?: string) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function tokenFor(role: "admin" | "doctor" | "patient"): string {
  const email = `${role}@test.com`;
  createTestUser({ email, password: "Pass123!", role, name: role });
  return loginUser({ email, password: "Pass123!" }).token;
}

const newUser = {
  email: "new@test.com",
  password: "Secret123!",
  name: "New User",
};

describe("POST /api/auth/register — control de rol", () => {
  it("registra como patient cuando no se envía rol", async () => {
    const res = await post("/api/auth/register", newUser);
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.user.role).toBe("patient");
  });

  it("permite el registro público con rol patient", async () => {
    const res = await post("/api/auth/register", {
      ...newUser,
      role: "patient",
    });

    expect(res.status).toBe(201);
  });

  it.each(["admin", "doctor"])(
    "rechaza con 401 el registro anónimo con rol %s",
    async (role) => {
      const res = await post("/api/auth/register", { ...newUser, role });

      expect(res.status).toBe(401);
      const row = getDb()
        .prepare("SELECT id FROM users WHERE email = ?")
        .get(newUser.email);
      expect(row).toBeUndefined();
    },
  );

  it.each(["patient", "doctor"] as const)(
    "rechaza con 403 que un %s cree una cuenta admin",
    async (callerRole) => {
      const res = await post(
        "/api/auth/register",
        { ...newUser, role: "admin" },
        tokenFor(callerRole),
      );

      expect(res.status).toBe(403);
      const row = getDb()
        .prepare("SELECT id FROM users WHERE email = ?")
        .get(newUser.email);
      expect(row).toBeUndefined();
    },
  );

  it("rechaza un token inválido al pedir rol admin", async () => {
    const res = await post(
      "/api/auth/register",
      { ...newUser, role: "admin" },
      "no-es-un-token",
    );

    expect(res.status).toBe(403);
  });

  it.each(["admin", "doctor"])(
    "permite a un admin crear una cuenta %s",
    async (role) => {
      const res = await post(
        "/api/auth/register",
        { ...newUser, role },
        tokenFor("admin"),
      );
      const body = await res.json();

      expect(res.status).toBe(201);
      expect(body.user.role).toBe(role);
    },
  );

  it("rechaza con 400 un rol desconocido", async () => {
    const res = await post("/api/auth/register", {
      ...newUser,
      role: "superuser",
    });

    expect(res.status).toBe(400);
  });
});

describe("audit log — credenciales", () => {
  function auditDetails(): string[] {
    const rows = getDb().prepare("SELECT details FROM audit_log").all() as {
      details: string;
    }[];
    return rows.map((r) => r.details);
  }

  it("no guarda la contraseña de un registro", async () => {
    await post("/api/auth/register", newUser);

    const details = auditDetails();
    expect(details).toHaveLength(1);
    expect(details[0]).not.toContain(newUser.password);
    expect(JSON.parse(details[0]).body).toEqual({
      email: newUser.email,
      password: "[REDACTED]",
      name: newUser.name,
    });
  });

  it("no guarda la contraseña de un login", async () => {
    createTestUser({
      email: "login@test.com",
      password: "LoginPass123!",
      role: "patient",
      name: "Login",
    });

    const res = await post("/api/auth/login", {
      email: "login@test.com",
      password: "LoginPass123!",
    });

    expect(res.status).toBe(200);
    const details = auditDetails();
    expect(details).toHaveLength(1);
    expect(details[0]).not.toContain("LoginPass123!");
  });
});

describe("redactSensitive", () => {
  it("redacta claves sensibles en cualquier nivel y sin distinguir mayúsculas", () => {
    const input = {
      email: "a@b.com",
      Password: "x",
      nested: { token: "t", keep: 1 },
      list: [{ password_hash: "h", name: "n" }],
    };

    expect(redactSensitive(input)).toEqual({
      email: "a@b.com",
      Password: "[REDACTED]",
      nested: { token: "[REDACTED]", keep: 1 },
      list: [{ password_hash: "[REDACTED]", name: "n" }],
    });
  });

  it("devuelve tal cual los valores que no son objetos", () => {
    expect(redactSensitive(undefined)).toBeUndefined();
    expect(redactSensitive(null)).toBeNull();
    expect(redactSensitive("texto")).toBe("texto");
  });
});

function postRaw(
  path: string,
  rawBody: string | undefined,
  headers: Record<string, string> = {},
) {
  return fetch(`${baseUrl}${path}`, { method: "POST", headers, body: rawBody });
}

const JSON_HEADERS = { "Content-Type": "application/json" };

function userByEmail(email: string) {
  return getDb().prepare("SELECT * FROM users WHERE email = ?").get(email) as
    | {
        id: number;
        email: string;
        role: string;
        name: string;
        password_hash: string;
      }
    | undefined;
}

function privilegedUserCount(): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role != 'patient'")
    .get() as { n: number };
  return row.n;
}

function auditCount(): number {
  return (
    getDb().prepare("SELECT COUNT(*) AS n FROM audit_log").get() as {
      n: number;
    }
  ).n;
}

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

const adminClaims = {
  userId: 999,
  email: "ghost@test.com",
  role: "admin",
  name: "Ghost",
};

describe("POST /api/auth/register — intentos de saltarse el control de rol", () => {
  it("trata role null como patient", async () => {
    const res = await post("/api/auth/register", { ...newUser, role: null });

    expect(res.status).toBe(201);
    expect(userByEmail(newUser.email)?.role).toBe("patient");
  });

  it.each([
    ["en mayúsculas", "ADMIN"],
    ["capitalizado", "Admin"],
    ["con espacio delante", " admin"],
    ["con espacio detrás", "admin "],
    ["con salto de línea", "admin\n"],
    ["con byte nulo", "admin\u0000"],
    ["cadena vacía", ""],
    ["array con admin", ["admin"]],
    ["array con patient y admin", ["patient", "admin"]],
    ["objeto", { role: "admin" }],
    ["objeto con toString", { toString: "admin" }],
    ["número", 1],
    ["cero", 0],
    ["booleano true", true],
    ["booleano false", false],
  ])(
    "rechaza con 400 y no crea usuario cuando role viene %s",
    async (_label, role) => {
      const res = await post("/api/auth/register", { ...newUser, role });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "role must be doctor, patient or admin",
      });
      expect(userByEmail(newUser.email)).toBeUndefined();
    },
  );

  it("con la clave role duplicada en el JSON aplica la última y exige admin", async () => {
    const raw = `{"email":"${newUser.email}","password":"${newUser.password}","name":"N","role":"patient","role":"admin"}`;

    const res = await postRaw("/api/auth/register", raw, JSON_HEADERS);

    expect(res.status).toBe(401);
    expect(userByEmail(newUser.email)).toBeUndefined();
  });

  it("ignora un role enviado por query string", async () => {
    const res = await post("/api/auth/register?role=admin", newUser);

    expect(res.status).toBe(201);
    expect(userByEmail(newUser.email)?.role).toBe("patient");
  });

  it("ignora campos extra como id, password_hash o is_admin", async () => {
    const res = await post("/api/auth/register", {
      ...newUser,
      id: 1,
      is_admin: true,
      admin: true,
      password_hash: "x",
      user: { role: "admin" },
    });

    expect(res.status).toBe(201);
    const user = userByEmail(newUser.email)!;
    expect(user.role).toBe("patient");
    expect(bcrypt.compareSync(newUser.password, user.password_hash)).toBe(true);
  });

  it("el token devuelto a un registro público tiene rol patient", async () => {
    const res = await post("/api/auth/register", newUser);
    const body = await res.json();

    expect(verifyToken(body.token).role).toBe("patient");
  });

  it.each([
    [
      "esquema Basic",
      () => `Basic ${Buffer.from("admin:admin").toString("base64")}`,
    ],
    ["token de admin sin esquema Bearer", () => tokenFor("admin")],
    ['"Bearer" sin token', () => "Bearer"],
    ['"Bearer " con token vacío', () => "Bearer "],
    [
      "token de admin pegado a Bearer sin espacio",
      () => `Bearer${tokenFor("admin")}`,
    ],
    ["token de admin con comillas", () => `Bearer "${tokenFor("admin")}"`],
    [
      "token caducado de admin",
      () =>
        `Bearer ${jwt.sign(adminClaims, config.jwtSecret, { expiresIn: -1 })}`,
    ],
    [
      "token de admin firmado con otro secreto",
      () =>
        `Bearer ${jwt.sign(adminClaims, "otro-secreto", { expiresIn: "1h" })}`,
    ],
    [
      "token sin firma (alg none) con rol admin",
      () =>
        `Bearer ${b64url({ alg: "none", typ: "JWT" })}.${b64url(adminClaims)}.`,
    ],
    [
      "token de patient con el payload alterado a admin",
      () => {
        const [h, p, sig] = tokenFor("patient").split(".");
        const claims = JSON.parse(Buffer.from(p, "base64url").toString());
        return `Bearer ${h}.${b64url({ ...claims, role: "admin" })}.${sig}`;
      },
    ],
    [
      "token firmado con rol ADMIN en mayúsculas",
      () =>
        `Bearer ${jwt.sign({ ...adminClaims, role: "ADMIN" }, config.jwtSecret)}`,
    ],
    [
      'token firmado con rol ["admin"]',
      () =>
        `Bearer ${jwt.sign({ ...adminClaims, role: ["admin"] }, config.jwtSecret)}`,
    ],
  ])("rechaza con 403 crear un admin con %s", async (_label, header) => {
    const res = await postRaw(
      "/api/auth/register",
      JSON.stringify({ ...newUser, role: "admin" }),
      {
        ...JSON_HEADERS,
        Authorization: header(),
      },
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Only an admin can create doctor or admin accounts",
    });
    expect(userByEmail(newUser.email)).toBeUndefined();
  });

  it.each(["patient", "doctor"] as const)(
    "rechaza con 403 que un %s cree una cuenta doctor",
    async (callerRole) => {
      const res = await post(
        "/api/auth/register",
        { ...newUser, role: "doctor" },
        tokenFor(callerRole),
      );

      expect(res.status).toBe(403);
      expect(userByEmail(newUser.email)).toBeUndefined();
    },
  );

  it("un token inválido no impide el registro público como patient", async () => {
    const res = await post("/api/auth/register", newUser, "no-es-un-token");

    expect(res.status).toBe(201);
    expect(userByEmail(newUser.email)?.role).toBe("patient");
  });

  it("un patient recién registrado no puede usar su token para crear un admin", async () => {
    const first = await (await post("/api/auth/register", newUser)).json();

    const res = await post(
      "/api/auth/register",
      {
        email: "second@test.com",
        password: "Secret123!",
        name: "Second",
        role: "admin",
      },
      first.token,
    );

    expect(res.status).toBe(403);
    expect(privilegedUserCount()).toBe(0);
  });

  it("rechaza el token de un usuario que ya no es admin en la base de datos", async () => {
    const token = tokenFor("admin");
    getDb()
      .prepare("UPDATE users SET role = 'patient' WHERE email = ?")
      .run("admin@test.com");

    const res = await post(
      "/api/auth/register",
      { ...newUser, role: "admin" },
      token,
    );

    expect(res.status).toBe(403);
    expect(userByEmail(newUser.email)).toBeUndefined();
  });

  it("rechaza el token de un admin cuya cuenta fue eliminada", async () => {
    const token = tokenFor("admin");
    getDb().prepare("DELETE FROM users WHERE email = ?").run("admin@test.com");

    const res = await post(
      "/api/auth/register",
      { ...newUser, role: "admin" },
      token,
    );

    expect(res.status).toBe(403);
    expect(userByEmail(newUser.email)).toBeUndefined();
  });

  it("no audita ni guarda la contraseña de un intento de escalada rechazado", async () => {
    await post("/api/auth/register", { ...newUser, role: "admin" });
    await post(
      "/api/auth/register",
      { ...newUser, role: "admin" },
      tokenFor("patient"),
    );

    const rows = getDb().prepare("SELECT details FROM audit_log").all() as {
      details: string;
    }[];
    expect(rows).toHaveLength(0);
  });
});

describe("POST /api/auth/register — validaciones y códigos de error", () => {
  it("devuelve 201 con token y usuario sin password_hash", async () => {
    const res = await post("/api/auth/register", newUser);
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(["token", "user"]);
    expect(body.user).toMatchObject({
      email: newUser.email,
      name: newUser.name,
      role: "patient",
    });
    expect(body.user.id).toEqual(expect.any(Number));
    expect(body.user).not.toHaveProperty("password_hash");
    expect(JSON.stringify(body)).not.toContain(newUser.password);
  });

  it("guarda la contraseña hasheada, nunca en texto plano", async () => {
    await post("/api/auth/register", newUser);

    const user = userByEmail(newUser.email)!;
    expect(user.password_hash).not.toBe(newUser.password);
    expect(bcrypt.compareSync(newUser.password, user.password_hash)).toBe(true);
  });

  it("el usuario registrado puede iniciar sesión con sus credenciales", async () => {
    await post("/api/auth/register", newUser);

    const res = await post("/api/auth/login", {
      email: newUser.email,
      password: newUser.password,
    });

    expect(res.status).toBe(200);
  });

  it.each(["email", "password", "name"] as const)(
    "rechaza con 400 si falta %s",
    async (field) => {
      const { [field]: _omitted, ...incomplete } = newUser;

      const res = await post("/api/auth/register", incomplete);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "email, password and name are required",
      });
      expect(userByEmail(newUser.email)).toBeUndefined();
    },
  );

  it.each(["email", "password", "name"] as const)(
    "rechaza con 400 si %s es una cadena vacía",
    async (field) => {
      const res = await post("/api/auth/register", { ...newUser, [field]: "" });

      expect(res.status).toBe(400);
    },
  );

  it.each([
    ["un objeto vacío", "{}"],
    ["un array", "[]"],
    [
      "un array con un usuario dentro",
      JSON.stringify([{ ...newUser, role: "admin" }]),
    ],
  ])("rechaza con 400 si el body es %s", async (_label, raw) => {
    const res = await postRaw("/api/auth/register", raw, JSON_HEADERS);

    expect(res.status).toBe(400);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({
      n: 0,
    });
  });

  it("rechaza con 400 una petición sin body ni Content-Type", async () => {
    const res = await postRaw("/api/auth/register", undefined);

    expect(res.status).toBe(400);
  });

  it("rechaza con 400 un body JSON enviado como text/plain", async () => {
    const res = await postRaw(
      "/api/auth/register",
      JSON.stringify({ ...newUser, role: "admin" }),
      {
        "Content-Type": "text/plain",
      },
    );

    expect(res.status).toBe(400);
    expect(userByEmail(newUser.email)).toBeUndefined();
  });

  it.each([
    ["JSON mal formado", '{"email": '],
    ["un string JSON", '"hola"'],
    ["null", "null"],
  ])("rechaza con 400 si el body es %s", async (_label, raw) => {
    const res = await postRaw("/api/auth/register", raw, JSON_HEADERS);

    expect(res.status).toBe(400);
  });

  it.each([
    ["password numérico", { password: 12345678 }],
    ["password como array", { password: ["Secret123!"] }],
    ["password como objeto", { password: { $ne: null } }],
    ["password booleano", { password: true }],
    ["email numérico", { email: 12345 }],
    ["email como array", { email: ["new@test.com"] }],
    ["email como objeto", { email: { $ne: null } }],
    ["name como objeto", { name: { first: "New" } }],
    ["name como array", { name: ["New"] }],
  ])("rechaza con 400, no con 500, un %s", async (_label, override) => {
    const res = await post("/api/auth/register", { ...newUser, ...override });

    expect(res.status).toBe(400);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({
      n: 0,
    });
  });

  it("rechaza con 409 un email ya registrado y conserva el usuario original", async () => {
    createTestUser({
      email: newUser.email,
      password: "Original123!",
      role: "doctor",
      name: "Original",
    });

    const res = await post("/api/auth/register", newUser);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Email already registered" });
    const user = userByEmail(newUser.email)!;
    expect(user.name).toBe("Original");
    expect(user.role).toBe("doctor");
    expect(bcrypt.compareSync("Original123!", user.password_hash)).toBe(true);
  });

  it("un 409 no deja rastro en el audit log", async () => {
    createTestUser({
      email: newUser.email,
      password: "Original123!",
      role: "patient",
      name: "Original",
    });

    await post("/api/auth/register", newUser);

    expect(auditCount()).toBe(0);
  });

  it("trata un email con inyección SQL como un valor literal", async () => {
    const email = "x@test.com'; DROP TABLE users; --";

    const res = await post("/api/auth/register", { ...newUser, email });

    expect(res.status).toBe(201);
    expect(userByEmail(email)?.email).toBe(email);
  });
});

describe("POST /api/auth/login — validaciones y códigos de error", () => {
  const credentials = { email: "login@test.com", password: "LoginPass123!" };

  function createLoginUser(role: "admin" | "doctor" | "patient" = "doctor") {
    return createTestUser({ ...credentials, role, name: "Login User" });
  }

  it("devuelve 200 con token y usuario sin password_hash", async () => {
    const id = createLoginUser();

    const res = await post("/api/auth/login", credentials);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["token", "user"]);
    expect(body.user).toMatchObject({
      id,
      email: credentials.email,
      role: "doctor",
      name: "Login User",
    });
    expect(body.user).not.toHaveProperty("password_hash");
  });

  it.each(["admin", "doctor", "patient"] as const)(
    "el token de un %s lleva su id y su rol",
    async (role) => {
      const id = createLoginUser(role);

      const body = await (await post("/api/auth/login", credentials)).json();

      expect(verifyToken(body.token)).toMatchObject({
        userId: id,
        email: credentials.email,
        role,
      });
    },
  );

  it.each([
    ["falta email", { password: "x" }],
    ["falta password", { email: "login@test.com" }],
    ["email es una cadena vacía", { email: "", password: "x" }],
    ["password es una cadena vacía", { email: "login@test.com", password: "" }],
    ["el body está vacío", {}],
    ["email es null", { email: null, password: "x" }],
  ])("rechaza con 400 si %s", async (_label, body) => {
    createLoginUser();

    const res = await post("/api/auth/login", body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "email and password are required",
    });
  });

  it("rechaza con 400 una petición sin body ni Content-Type", async () => {
    const res = await postRaw("/api/auth/login", undefined);

    expect(res.status).toBe(400);
  });

  it("rechaza con 401 una contraseña incorrecta, sin token", async () => {
    createLoginUser();

    const res = await post("/api/auth/login", {
      ...credentials,
      password: "Incorrecta123!",
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid credentials" });
  });

  it("responde igual a un email inexistente que a una contraseña incorrecta", async () => {
    createLoginUser();

    const wrongPassword = await post("/api/auth/login", {
      ...credentials,
      password: "Incorrecta123!",
    });
    const unknownEmail = await post("/api/auth/login", {
      email: "nadie@test.com",
      password: "Incorrecta123!",
    });

    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(await unknownEmail.json()).toEqual(await wrongPassword.json());
  });

  it.each([
    ["con distinta capitalización", "loginpass123!"],
    ["con un espacio al final", "LoginPass123! "],
    ["que es solo un prefijo", "LoginPass"],
  ])("rechaza con 401 una contraseña %s", async (_label, password) => {
    createLoginUser();

    const res = await post("/api/auth/login", { ...credentials, password });

    expect(res.status).toBe(401);
  });

  it.each([
    ["inyección SQL en el email", { email: "' OR '1'='1' --", password: "x" }],
    ["el hash almacenado como contraseña", null],
  ])("rechaza con 401 %s", async (_label, body) => {
    createLoginUser();
    const attempt = body ?? {
      email: credentials.email,
      password: userByEmail(credentials.email)!.password_hash,
    };

    const res = await post("/api/auth/login", attempt);

    expect(res.status).toBe(401);
  });

  it.each([
    ["password numérico", { password: 12345 }],
    ["password como array", { password: ["LoginPass123!"] }],
    ["password como objeto", { password: { $ne: null } }],
    ["password booleano", { password: true }],
    ["email como objeto", { email: { $ne: null } }],
    ["email como array", { email: ["login@test.com"] }],
  ])("rechaza con 400, no con 500, un %s", async (_label, override) => {
    createLoginUser();

    const res = await post("/api/auth/login", { ...credentials, ...override });

    expect(res.status).toBe(400);
  });

  it("no audita un login fallido ni guarda la contraseña intentada", async () => {
    createLoginUser();

    await post("/api/auth/login", {
      ...credentials,
      password: "Incorrecta123!",
    });
    await post("/api/auth/login", {
      email: "nadie@test.com",
      password: "Otra123!",
    });
    await post("/api/auth/login", { email: credentials.email });

    expect(auditCount()).toBe(0);
  });

  it("un login correcto queda auditado sin contraseña ni token", async () => {
    createLoginUser();

    const body = await (await post("/api/auth/login", credentials)).json();

    const rows = getDb().prepare("SELECT * FROM audit_log").all() as {
      action: string;
      details: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe("POST");
    expect(rows[0].details).not.toContain(credentials.password);
    expect(rows[0].details).not.toContain(body.token);
    expect(JSON.parse(rows[0].details).body).toEqual({
      email: credentials.email,
      password: "[REDACTED]",
    });
  });
});

describe("audit log — credenciales con otros nombres de campo", () => {
  it.each([
    "confirmPassword",
    "password_confirmation",
    "passwordConfirm",
    "repeat_password",
  ])(
    "no guarda en texto plano la contraseña repetida en el campo %s",
    async (field) => {
      const res = await post("/api/auth/register", {
        ...newUser,
        [field]: newUser.password,
      });

      expect(res.status).toBe(201);
      const rows = getDb().prepare("SELECT details FROM audit_log").all() as {
        details: string;
      }[];
      expect(rows).toHaveLength(1);
      expect(rows[0].details).not.toContain(newUser.password);
    },
  );
});
