import type { Request, Response, NextFunction } from "express";
import { config } from "../config";

/** Error de aplicación con estado HTTP y código opcionales. */
export interface AppError extends Error {
  statusCode?: number;
  code?: string;
}

/**
 * Manejador global de errores. En desarrollo devuelve mensaje, stack y código;
 * en producción oculta el detalle de los errores 5xx.
 *
 * FIXME: en desarrollo se envía el mensaje SQL completo al cliente, lo que expone
 * información interna de la base de datos.
 *
 * @param err Error capturado
 * @param req Petición
 * @param res Respuesta
 * @param _next No se usa; Express lo requiere para reconocer el manejador
 */
export function errorHandler(
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = err.statusCode || 500;

  if (config.isDevelopment) {
    res.status(statusCode).json({
      error: err.message,
      stack: err.stack,
      code: err.code,
    });
    return;
  }

  res.status(statusCode).json({
    error: statusCode >= 500 ? "Internal server error" : err.message,
  });
}
