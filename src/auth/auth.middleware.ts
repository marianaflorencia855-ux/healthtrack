import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "./auth.service";
import type { TokenPayload, Role } from "./auth.types";

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

/**
 * Exige un token Bearer válido y deja su contenido en req.user. Responde 401 si falta o no es válido.
 *
 * @param req Petición
 * @param res Respuesta
 * @param next Siguiente middleware
 */
export function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "No token provided" });
    return;
  }

  const token = authHeader.slice(7);
  try {
    req.user = verifyToken(token);
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

/**
 * Crea un middleware que solo deja pasar a los roles indicados.
 *
 * @param roles Roles permitidos
 * @returns Middleware que responde 401 sin usuario y 403 sin permisos
 */
export function authorize(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}
