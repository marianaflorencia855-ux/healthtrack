/** Gravedad de una alerta. */
export type AlertSeverity = "warning" | "critical";

/** Tipo de métrica de una alerta. La presión arterial se divide en sus dos componentes. */
export type AlertMetricType =
  | "blood_pressure_systolic"
  | "blood_pressure_diastolic"
  | "glucose"
  | "heart_rate"
  | "temperature"
  | "oxygen_saturation";

/** Alerta tal como la expone la API (camelCase). */
export interface Alert {
  id: number;
  patientId: number;
  metricType: string;
  value: number;
  severity: AlertSeverity;
  createdAt: string;
  acknowledged: boolean;
}

/** Fila de la tabla alerts. */
export interface AlertRow {
  id: number;
  patient_id: number;
  metric_id: number | null;
  metric_type: string;
  value: number;
  severity: AlertSeverity;
  created_at: string;
  acknowledged: number;
}

/** Datos para crear una alerta. */
export interface CreateAlertInput {
  patientId: number;
  metricId: number;
  metricType: string;
  value: number;
  severity: AlertSeverity;
}
