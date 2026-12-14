/** Origen de una notificación. */
export type NotificationType =
  "metric_warning" | "metric_critical" | "appointment_reminder" | "general";
/** Gravedad de una notificación. */
export type NotificationSeverity = "info" | "warning" | "critical";

/** Fila de la tabla notifications. */
export interface Notification {
  id: number;
  patient_id: number;
  type: NotificationType;
  title: string;
  message: string;
  severity: NotificationSeverity;
  /** 0 o 1 (SQLite). */
  read: number;
  related_metric_id: number | null;
  created_at: string;
  patient_name?: string;
}

/** Datos para crear una notificación. */
export interface CreateNotificationDTO {
  patient_id: number;
  type: NotificationType;
  title: string;
  message: string;
  severity: NotificationSeverity;
  related_metric_id?: number;
}
