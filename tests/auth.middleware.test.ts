/** @file Tests de los middlewares authenticate y authorize. */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import { verifyToken, loginUser, registerUser } from "../src/auth/auth.service";
import { authenticate, authorize } from "../src/auth/auth.middleware";
import { config } from "../src/config";
import type { TokenPayload } from "../src/auth/auth.types";
import { createTestUser, startTestServer } from "./setup";

const payload: TokenPayload = {
  userId: 7,
  email: "doc@test.com",
  role: "doctor",
  name: "Doc",
};

function sign(
  p: object,
  options: jwt.SignOptions = { expiresIn: "1h" },
  secret = config.jwtSecret,
): string {
  return jwt.sign(p, secret, options);
}

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function unsignedToken(p: object): string {
  return `${b64url({ alg: "none", typ: "JWT" })}.${b64url(p)}.`;
}

function tamperPayload(token: string, changes: object): string {
  const [header, body, signature] = token.split(".");
  const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
  return `${header}.${b64url({ ...decoded, ...changes })}.${signature}`;
}

describe("verifyToken", () => {
  it("devuelve el payload de un token válido", () => {
    const result = verifyToken(sign(payload));

    expect(result).toMatchObject(payload);
  });

  it("acepta el token emitido por loginUser y refleja el usuario de la base de datos", () => {
    const id = createTestUser({
      email: "a@test.com",
      password: "Pass123!",
      role: "admin",
      name: "Ada",
    });

    const result = verifyToken(
      loginUser({ email: "a@test.com", password: "Pass123!" }).token,
    );

    expect(result).toMatchObject({
      userId: id,
      email: "a@test.com",
      role: "admin",
      name: "Ada",
    });
  });

  it("el token emitido caduca a las 24 horas", () => {
    const { token } = registerUser({
      email: "b@test.com",
      password: "Pass123!",
      name: "B",
      role: "patient",
    });

    const decoded = jwt.decode(token) as { iat: number; exp: number };

    expect(decoded.exp - decoded.iat).toBe(24 * 60 * 60);
  });

  it("el token emitido no contiene el hash de la contraseña", () => {
    const { token } = registerUser({
      email: "c@test.com",
      password: "Pass123!",
      name: "C",
      role: "patient",
    });

    const decoded = jwt.decode(token) as Record<string, unknown>;

    expect(Object.keys(decoded).sort()).toEqual([
      "email",
      "exp",
      "iat",
      "name",
      "role",
      "userId",
    ]);
  });

  it.each([
    ["una cadena vacía", ""],
    ["texto que no es un JWT", "no-es-un-token"],
    ["un JWT con solo dos partes", "aaa.bbb"],
    ["un JWT con partes que no son base64 válido", "a.b.c"],
  ])("lanza con %s", (_label, token) => {
    expect(() => verifyToken(token)).toThrow();
  });

  it("lanza TokenExpiredError con un token caducado", () => {
    const expired = sign(payload, { expiresIn: -1 });

    expect(() => verifyToken(expired)).toThrow(jwt.TokenExpiredError);
  });

  it("lanza con un token firmado con otro secreto", () => {
    const forged = sign(
      { ...payload, role: "admin" },
      { expiresIn: "1h" },
      "otro-secreto",
    );

    expect(() => verifyToken(forged)).toThrow(jwt.JsonWebTokenError);
  });

  it("lanza con un token sin firma (alg none)", () => {
    expect(() =>
      verifyToken(unsignedToken({ ...payload, role: "admin" })),
    ).toThrow();
  });

  it("lanza si se altera el payload de un token válido", () => {
    const tampered = tamperPayload(sign(payload), { role: "admin" });

    expect(() => verifyToken(tampered)).toThrow(jwt.JsonWebTokenError);
  });

  it("lanza si se elimina la firma de un token válido", () => {
    const [header, body] = sign(payload).split(".");

    expect(() => verifyToken(`${header}.${body}.`)).toThrow();
  });

  it("lanza con un token que aún no es válido (nbf en el futuro)", () => {
    const notYet = sign(payload, { expiresIn: "2h", notBefore: "1h" });

    expect(() => verifyToken(notYet)).toThrow(jwt.NotBeforeError);
  });
});

describe("middlewares authenticate y authorize (HTTP)", () => {
  let baseUrl: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const app = express();
    app.get("/whoami", authenticate, (req, res) => {
      res.json({ data: req.user });
    });
    app.get("/admin-only", authenticate, authorize("admin"), (_req, res) => {
      res.json({ data: "ok" });
    });
    app.get(
      "/staff",
      authenticate,
      authorize("admin", "doctor"),
      (_req, res) => {
        res.json({ data: "ok" });
      },
    );
    app.get("/unguarded", authorize("admin"), (_req, res) => {
      res.json({ data: "ok" });
    });
    app.get("/nobody", authenticate, authorize(), (_req, res) => {
      res.json({ data: "ok" });
    });
    ({ baseUrl, close } = await startTestServer(app));
  });

  afterAll(() => close());

  function get(path: string, authorization?: string) {
    return fetch(`${baseUrl}${path}`, {
      headers:
        authorization === undefined ? {} : { Authorization: authorization },
    });
  }

  describe("authenticate", () => {
    it('responde 401 "No token provided" sin cabecera Authorization', async () => {
      const res = await get("/whoami");

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "No token provided" });
    });

    it.each([
      ["el token sin esquema Bearer", () => sign(payload)],
      [
        "el esquema Basic",
        () => `Basic ${Buffer.from("admin:admin").toString("base64")}`,
      ],
      ['"Bearer" pegado al token sin espacio', () => `Bearer${sign(payload)}`],
      ["el esquema Token", () => `Token ${sign(payload)}`],
      ['"Bearer" sin token', () => "Bearer   "],
    ])('responde 401 "No token provided" con %s', async (_label, header) => {
      const res = await get("/whoami", header());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "No token provided" });
    });

    it.each([
      ["un token que no es un JWT", () => "Bearer no-es-un-token"],
      ["un token caducado", () => `Bearer ${sign(payload, { expiresIn: -1 })}`],
      [
        "un token firmado con otro secreto",
        () => `Bearer ${sign(payload, { expiresIn: "1h" }, "otro-secreto")}`,
      ],
      [
        "un token sin firma (alg none)",
        () => `Bearer ${unsignedToken({ ...payload, role: "admin" })}`,
      ],
      [
        "un token con el payload alterado",
        () => `Bearer ${tamperPayload(sign(payload), { role: "admin" })}`,
      ],
      [
        "dos espacios entre Bearer y el token",
        () => `Bearer  ${sign(payload)}`,
      ],
    ])(
      'responde 401 "Invalid or expired token" con %s',
      async (_label, header) => {
        const res = await get("/whoami", header());

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "Invalid or expired token" });
      },
    );

    it("con un token válido deja pasar y expone el payload en req.user", async () => {
      const res = await get("/whoami", `Bearer ${sign(payload)}`);

      expect(res.status).toBe(200);
      expect((await res.json()).data).toMatchObject(payload);
    });

    it("no ejecuta el handler cuando el token es inválido", async () => {
      const res = await get("/admin-only", "Bearer no-es-un-token");

      expect(res.status).toBe(401);
      expect(await res.json()).not.toHaveProperty("data");
    });
  });

  describe("authorize", () => {
    it.each([
      ["admin", "/admin-only", 200],
      ["doctor", "/admin-only", 403],
      ["patient", "/admin-only", 403],
      ["admin", "/staff", 200],
      ["doctor", "/staff", 200],
      ["patient", "/staff", 403],
    ] as const)("rol %s en %s responde %i", async (role, path, status) => {
      const res = await get(path, `Bearer ${sign({ ...payload, role })}`);

      expect(res.status).toBe(status);
    });

    it('responde 403 "Insufficient permissions" sin revelar datos', async () => {
      const res = await get(
        "/admin-only",
        `Bearer ${sign({ ...payload, role: "patient" })}`,
      );

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "Insufficient permissions" });
    });

    it.each([
      ["en mayúsculas", "ADMIN"],
      ["con espacios", " admin "],
      ["como array", ["admin"]],
      ["inexistente", "superuser"],
      ["ausente", undefined],
    ])(
      "responde 403 a un token firmado cuyo rol viene %s",
      async (_label, role) => {
        const res = await get(
          "/admin-only",
          `Bearer ${sign({ ...payload, role })}`,
        );

        expect(res.status).toBe(403);
      },
    );

    it('responde 401 "Not authenticated" si no hay usuario autenticado', async () => {
      const res = await get(
        "/unguarded",
        `Bearer ${sign({ ...payload, role: "admin" })}`,
      );

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Not authenticated" });
    });

    it("sin roles permitidos rechaza incluso a un admin", async () => {
      const res = await get(
        "/nobody",
        `Bearer ${sign({ ...payload, role: "admin" })}`,
      );

      expect(res.status).toBe(403);
    });

    it("responde 401, no 403, cuando falta el token en una ruta restringida", async () => {
      const res = await get("/admin-only");

      expect(res.status).toBe(401);
    });
  });
});
