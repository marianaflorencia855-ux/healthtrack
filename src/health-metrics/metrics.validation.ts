import type { MetricType } from "./metrics.types";

/** Tipos de métrica válidos y su unidad. */
const VALID_UNITS: Record<MetricType, string> = {
  blood_pressure: "mmHg",
  glucose: "mg/dL",
  weight: "kg",
  heart_rate: "bpm",
  temperature: "°C",
  oxygen_saturation: "%",
};

/**
 * Indica si es un número finito o un texto numérico no vacío.
 * Rechaza "", espacios, booleanos, arrays, NaN e Infinity.
 *
 * @param v Valor a comprobar
 */
function isFiniteNumeric(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") return v.trim() !== "" && Number.isFinite(Number(v));
  return false;
}

/**
 * Valida el body de registro de una métrica.
 *
 * DEBT: no exige secondary_value cuando metric_type es blood_pressure, así que la API acepta
 * una presión arterial sin diastólica.
 *
 * @param body Body de la petición
 * @returns null si es válido, o el primer mensaje de error
 */
export function validateCreateMetric(
  body: Record<string, unknown>,
): string | null {
  if (!body.patient_id) return "patient_id is required";
  if (!body.metric_type) return "metric_type is required";
  if (body.value === undefined || body.value === null)
    return "value is required";
  if (!body.unit) return "unit is required";
  if (!body.recorded_at) return "recorded_at is required";

  const validTypes = Object.keys(VALID_UNITS);
  if (!validTypes.includes(body.metric_type as string)) {
    return `metric_type must be one of: ${validTypes.join(", ")}`;
  }

  if (!isFiniteNumeric(body.value)) return "value must be a number";
  if (Number(body.value) < 0) return "value must be positive";

  if (
    body.secondary_value !== undefined &&
    body.secondary_value !== null &&
    !isFiniteNumeric(body.secondary_value)
  ) {
    return "secondary_value must be a number";
  }

  const dtRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
  if (typeof body.recorded_at !== "string" || !dtRegex.test(body.recorded_at)) {
    return "recorded_at must be ISO 8601 format";
  }

  return null;
}
