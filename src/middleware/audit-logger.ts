import type { Request, Response, NextFunction } from "express";
import { getDb } from "../database/connection";

/**
 * Fragmentos de nombres de campo que nunca deben persistirse en el audit log (credenciales y secretos).
 * La clave se normaliza (minúsculas, sin separadores) para cubrir variantes como newPassword,
 * confirm_password, new-password, accessToken o api_key.
 */
const SENSITIVE_FRAGMENTS = ["password", "passwd", "secret", "token"];
const SENSITIVE_EXACT = new Set(["pwd", "jwt", "apikey", "authorization"]);

/** Profundidad máxima al redactar: evita desbordar la pila con bodies hostiles. */
const MAX_DEPTH = 20;

/**
 * Indica si una clave corresponde a un dato sensible.
 *
 * @param key Nombre del campo
 * @returns true si su valor debe ocultarse
 */
function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    SENSITIVE_EXACT.has(normalized) ||
    SENSITIVE_FRAGMENTS.some((fragment) => normalized.includes(fragment))
  );
}

/**
 * Copia un valor ocultando recursivamente los campos sensibles.
 *
 * @param value Valor a redactar
 * @param depth Nivel de anidamiento actual
 * @returns Copia con los secretos como "[REDACTED]" y lo que supera la profundidad máxima como "[TRUNCATED]"
 */
export function redactSensitive(value: unknown, depth = 0): unknown {
  if (value && typeof value === "object" && depth >= MAX_DEPTH) {
    return "[TRUNCATED]";
  }
  if (Array.isArray(value))
    return value.map((v) => redactSensitive(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [
        key,
        isSensitiveKey(key) ? "[REDACTED]" : redactSensitive(val, depth + 1),
      ]),
    );
  }
  return value;
}

/**
 * Middleware que registra en audit_log las mutaciones exitosas (POST, PUT, PATCH, DELETE)
 * respondidas con res.json. Un fallo al registrar no interrumpe la respuesta.
 *
 * @param req Petición
 * @param res Respuesta
 * @param next Siguiente middleware
 */
export function auditLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const originalSend = res.json.bind(res);

  res.json = function (body: unknown) {
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
      res.statusCode < 400
    ) {
      try {
        const db = getDb();
        const fullPath = req.originalUrl.split("?")[0];
        const parts = fullPath.split("/").filter(Boolean);
        if (parts[0] === "api") parts.shift();
        const resource = parts[0] || "unknown";
        const resourceId = parts[1] ? parseInt(parts[1], 10) : null;

        db.prepare(
          `
          INSERT INTO audit_log (user_id, action, resource, resource_id, details, ip_address)
          VALUES (?, ?, ?, ?, ?, ?)
        `,
        ).run(
          req.user?.userId ?? null,
          req.method,
          resource,
          isNaN(resourceId as number) ? null : resourceId,
          JSON.stringify({ path: fullPath, body: redactSensitive(req.body) }),
          req.ip || req.connection.remoteAddress || null,
        );
      } catch {
      }
    }
    return originalSend(body);
  };

  next();
}
