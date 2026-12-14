import { Router } from "express";
import { authenticate } from "../auth/auth.middleware";
import {
  getAlertsByPatient,
  acknowledgeAlert,
  AlertError,
} from "./alerts.service";
import type { Request, Response } from "express";

const router = Router();

/**
 * Convierte un parámetro de ruta en un id entero positivo.
 *
 * @param raw Parámetro sin procesar
 * @returns El id, o null si no es válido
 */
function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** GET /api/alerts/:patientId. Lista alertas, con filtro opcional acknowledged. */
router.get("/:patientId", authenticate, (req: Request, res: Response) => {
  const patientId = parseId(req.params.patientId);
  if (patientId === null) {
    res.status(400).json({ error: "Invalid patient id" });
    return;
  }

  let acknowledged: boolean | undefined;
  if (req.query.acknowledged !== undefined) {
    if (req.query.acknowledged === "true") acknowledged = true;
    else if (req.query.acknowledged === "false") acknowledged = false;
    else {
      res.status(400).json({ error: "acknowledged must be 'true' or 'false'" });
      return;
    }
  }

  try {
    const alerts = getAlertsByPatient(patientId, req.user!, acknowledged);
    res.json({ data: alerts, count: alerts.length });
  } catch (err) {
    if (err instanceof AlertError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: "Failed to fetch alerts" });
  }
});

/** PATCH /api/alerts/:id/acknowledge. Marca una alerta como reconocida. */
router.patch(
  "/:id/acknowledge",
  authenticate,
  (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
      res.status(400).json({ error: "Invalid alert id" });
      return;
    }

    try {
      const alert = acknowledgeAlert(id, req.user!);
      res.json({ data: alert });
    } catch (err) {
      if (err instanceof AlertError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Failed to acknowledge alert" });
    }
  },
);

export default router;
