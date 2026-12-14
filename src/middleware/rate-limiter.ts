import type { Request, Response, NextFunction } from "express";
import { config } from "../config";

/** Contador de peticiones de una IP dentro de la ventana actual. */
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();

/** Elimina cada minuto las entradas expiradas. */
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt < now) store.delete(key);
  }
}, 60_000);

/**
 * Middleware de rate limiting en memoria por IP. Añade las cabeceras X-RateLimit-*
 * y responde 429 al superar el máximo.
 *
 * @param req Petición
 * @param res Respuesta
 * @param next Siguiente middleware
 */
export function rateLimiter(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const ip = req.ip || req.connection.remoteAddress || "unknown";
  const now = Date.now();

  let entry = store.get(ip);
  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + config.rateLimit.windowMs };
    store.set(ip, entry);
  }

  entry.count++;

  res.setHeader("X-RateLimit-Limit", config.rateLimit.max);
  res.setHeader(
    "X-RateLimit-Remaining",
    Math.max(0, config.rateLimit.max - entry.count),
  );
  res.setHeader("X-RateLimit-Reset", Math.ceil(entry.resetAt / 1000));

  if (entry.count > config.rateLimit.max) {
    res
      .status(429)
      .json({ error: "Too many requests. Please try again later." });
    return;
  }

  next();
}
