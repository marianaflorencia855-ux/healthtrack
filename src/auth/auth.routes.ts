import { Router } from "express";
import { registerUser, loginUser, verifyToken } from "./auth.service";
import type { Request, Response } from "express";
import type { Role } from "./auth.types";
import { getDb } from "../database/connection";

const router = Router();

/**
 * Indica si la petición trae un token de un admin. El rol se confirma en la base de datos
 * porque el del token puede estar desactualizado.
 *
 * @param req Petición
 * @returns true si el usuario es admin
 */
function isAdminRequest(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  try {
    const payload = verifyToken(authHeader.slice(7));
    const row = getDb()
      .prepare("SELECT role FROM users WHERE id = ?")
      .get(payload.userId) as { role: string } | undefined;
    return row?.role === "admin";
  } catch {
    return false;
  }
}

/**
 * POST /api/auth/register. El registro público solo crea pacientes (rol por defecto);
 * crear cuentas doctor o admin exige el token de un admin, para evitar la escalada de privilegios.
 */
router.post("/register", (req: Request, res: Response) => {
  const { email, password, name } = req.body;
  const role: Role = req.body.role ?? "patient";

  if (
    !email ||
    !password ||
    !name ||
    typeof email !== "string" ||
    typeof password !== "string" ||
    typeof name !== "string"
  ) {
    res.status(400).json({ error: "email, password and name are required" });
    return;
  }

  const validRoles: Role[] = ["doctor", "patient", "admin"];
  if (!validRoles.includes(role)) {
    res.status(400).json({ error: "role must be doctor, patient or admin" });
    return;
  }

  if (role !== "patient" && !isAdminRequest(req)) {
    const hasToken = Boolean(req.headers.authorization);
    res.status(hasToken ? 403 : 401).json({
      error: "Only an admin can create doctor or admin accounts",
    });
    return;
  }

  try {
    const result = registerUser({ email, password, name, role });
    res.status(201).json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Registration failed";
    if (message === "Email already registered") {
      res.status(409).json({ error: message });
    } else {
      res.status(500).json({ error: message });
    }
  }
});

/** POST /api/auth/login. Devuelve token y usuario, o 401 si las credenciales no son válidas. */
router.post("/login", (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (
    !email ||
    !password ||
    typeof email !== "string" ||
    typeof password !== "string"
  ) {
    res.status(400).json({ error: "email and password are required" });
    return;
  }

  try {
    const result = loginUser({ email, password });
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Login failed";
    if (message === "Invalid credentials") {
      res.status(401).json({ error: message });
    } else {
      res.status(500).json({ error: message });
    }
  }
});

export default router;
