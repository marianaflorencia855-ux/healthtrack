import { getDb } from "../database/connection";
import type {
  HealthMetric,
  CreateMetricDTO,
  MetricSummary,
  MetricType,
  MetricRange,
} from "./metrics.types";
import { createNotification } from "../notifications/notifications.service";
import { createAlert } from "../alerts/alerts.service";
import type { AlertSeverity } from "../alerts/alerts.types";

/** Rangos de las métricas de salud. weight no tiene rango. */
const METRIC_RANGES: Partial<Record<MetricType, MetricRange>> = {
  blood_pressure: {
    normalMin: 90,
    normalMax: 120,
    warningMin: 80,
    warningMax: 140,
    criticalMin: 0,
    criticalMax: 999,
  },
  glucose: {
    normalMin: 70,
    normalMax: 100,
    warningMin: 54,
    warningMax: 125,
    criticalMin: 0,
    criticalMax: 999,
  },
  heart_rate: {
    normalMin: 60,
    normalMax: 100,
    warningMin: 50,
    warningMax: 120,
    criticalMin: 0,
    criticalMax: 999,
  },
  temperature: {
    normalMin: 36.1,
    normalMax: 37.2,
    warningMin: 35.5,
    warningMax: 38.0,
    criticalMin: 0,
    criticalMax: 999,
  },
  oxygen_saturation: {
    normalMin: 95,
    normalMax: 100,
    warningMin: 90,
    warningMax: 100,
    criticalMin: 0,
    criticalMax: 999,
  },
};

/**
 * Clasifica el valor de una métrica. Para blood_pressure evalúa la sistólica.
 *
 * @param metricType Tipo de métrica
 * @param value Valor medido
 * @returns Estado del valor; las métricas sin rango son siempre "normal"
 */
export function checkMetricStatus(
  metricType: MetricType,
  value: number,
): "normal" | "warning" | "critical" {
  const range = METRIC_RANGES[metricType];
  if (!range) return "normal";

  if (value >= range.normalMin && value <= range.normalMax) return "normal";

  if (metricType === "blood_pressure") {
    if (value > 140 || value < 80) return "critical";
    return "warning";
  }
  if (metricType === "glucose") {
    if (value > 125 || value < 54) return "critical";
    return "warning";
  }
  if (metricType === "heart_rate") {
    if (value > 120 || value < 50) return "critical";
    return "warning";
  }
  if (metricType === "temperature") {
    if (value > 38.0 || value < 35.5) return "critical";
    return "warning";
  }
  if (metricType === "oxygen_saturation") {
    if (value < 90) return "critical";
    return "warning";
  }

  return "normal";
}

/**
 * Clasifica una presión diastólica.
 * Normal 60-80, advertencia 81-90 o <60, crítico >90 o <50.
 *
 * @param value Valor diastólico en mmHg
 * @returns Estado del valor
 */
export function checkDiastolicStatus(
  value: number,
): "normal" | "warning" | "critical" {
  if (value >= 60 && value <= 80) return "normal";
  if (value > 90 || value < 50) return "critical";
  return "warning";
}

/**
 * Lista las métricas de un paciente, de la más reciente a la más antigua.
 *
 * @param patientId Id del paciente
 * @param filters Tipo y rango de fechas opcionales
 * @returns Métricas
 */
export function getMetricsByPatient(
  patientId: number,
  filters: { type?: string; dateFrom?: string; dateTo?: string },
): HealthMetric[] {
  const db = getDb();

  let query = `
    SELECT hm.*, u.name as recorded_by_name
    FROM health_metrics hm
    LEFT JOIN users u ON hm.recorded_by = u.id
    WHERE hm.patient_id = ?
  `;
  const params: unknown[] = [patientId];

  if (filters.type) {
    query += " AND hm.metric_type = ?";
    params.push(filters.type);
  }
  if (filters.dateFrom) {
    query += " AND hm.recorded_at >= ?";
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    query += " AND hm.recorded_at <= ?";
    params.push(filters.dateTo);
  }

  query += " ORDER BY hm.recorded_at DESC";

  return db.prepare(query).all(...params) as HealthMetric[];
}

/**
 * Resume cada tipo de métrica: último valor, media, mínimo, máximo, tendencia y estado.
 * La tendencia compara las 3 últimas lecturas con las 3 anteriores (umbral del 3 %).
 *
 * DEBT: consulta N+1, una query por tipo de métrica en lugar de una sola con GROUP BY.
 *
 * @param patientId Id del paciente
 * @returns Resúmenes de los tipos con datos
 */
export function getPatientSummary(patientId: number): MetricSummary[] {
  const db = getDb();
  const metricTypes: MetricType[] = [
    "blood_pressure",
    "glucose",
    "weight",
    "heart_rate",
    "temperature",
    "oxygen_saturation",
  ];
  const summaries: MetricSummary[] = [];

  for (const metricType of metricTypes) {
    const metrics = db
      .prepare(
        `
      SELECT value, secondary_value, recorded_at
      FROM health_metrics
      WHERE patient_id = ? AND metric_type = ?
      ORDER BY recorded_at DESC
    `,
      )
      .all(patientId, metricType) as {
      value: number;
      secondary_value: number | null;
      recorded_at: string;
    }[];

    if (metrics.length === 0) continue;

    const values = metrics.map((m) => m.value);
    const latest = metrics[0];
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const min = Math.min(...values);
    const max = Math.max(...values);

    let trend: "rising" | "falling" | "stable" = "stable";
    if (metrics.length >= 6) {
      const recent = values.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
      const older = values.slice(3, 6).reduce((a, b) => a + b, 0) / 3;
      const diff = recent - older;
      if (Math.abs(diff) > older * 0.03) {
        trend = diff > 0 ? "rising" : "falling";
      }
    }

    summaries.push({
      metric_type: metricType,
      latest_value: latest.value,
      latest_secondary_value: latest.secondary_value,
      latest_recorded_at: latest.recorded_at,
      avg_value: Math.round(avg * 10) / 10,
      min_value: min,
      max_value: max,
      count: metrics.length,
      trend,
      status: checkMetricStatus(metricType, latest.value),
    });
  }

  return summaries;
}

/**
 * Guarda una métrica y, en la misma transacción, genera la notificación y las alertas si está fuera de rango.
 *
 * DEBT: el mensaje de la notificación no incluye el valor que la disparó.
 *
 * @param dto Datos de la métrica
 * @param recordedByUserId Usuario que la registra
 * @returns Métrica creada
 */
export function createMetric(
  dto: CreateMetricDTO,
  recordedByUserId: number,
): HealthMetric {
  const db = getDb();

  const run = db.transaction((): HealthMetric => {
    const result = db
      .prepare(
        `
    INSERT INTO health_metrics (patient_id, metric_type, value, secondary_value, unit, recorded_at, recorded_by, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
      )
      .run(
        dto.patient_id,
        dto.metric_type,
        dto.value,
        dto.secondary_value ?? null,
        dto.unit,
        dto.recorded_at,
        recordedByUserId,
        dto.notes ?? null,
      );

    const metricId = result.lastInsertRowid as number;
    const metric = db
      .prepare(
        `
    SELECT hm.*, u.name as recorded_by_name
    FROM health_metrics hm
    LEFT JOIN users u ON hm.recorded_by = u.id
    WHERE hm.id = ?
  `,
      )
      .get(metricId) as HealthMetric;

    const value = Number(dto.value);

    const status = checkMetricStatus(dto.metric_type, value);
    if (status === "warning" || status === "critical") {
      const metricLabel = dto.metric_type.replace(/_/g, " ");
      const severityLabel = status === "critical" ? "crítico" : "advertencia";

      createNotification({
        patient_id: dto.patient_id,
        type: status === "critical" ? "metric_critical" : "metric_warning",
        title: `${metricLabel} ${severityLabel}`,
        message: `Nivel de ${metricLabel} fuera de rango normal`,
        severity: status,
        related_metric_id: metricId,
      });
    }

    const candidates: { type: string; value: number; status: string }[] = [];
    if (dto.metric_type === "blood_pressure") {
      candidates.push({
        type: "blood_pressure_systolic",
        value,
        status,
      });
      if (dto.secondary_value !== undefined && dto.secondary_value !== null) {
        const diastolic = Number(dto.secondary_value);
        candidates.push({
          type: "blood_pressure_diastolic",
          value: diastolic,
          status: checkDiastolicStatus(diastolic),
        });
      }
    } else {
      candidates.push({ type: dto.metric_type, value, status });
    }
    for (const c of candidates) {
      if (c.status === "warning" || c.status === "critical") {
        createAlert({
          patientId: dto.patient_id,
          metricId,
          metricType: c.type,
          value: c.value,
          severity: c.status as AlertSeverity,
        });
      }
    }

    return metric;
  });

  return run();
}
