/** Estado de una cita. */
export type AppointmentStatus =
  "scheduled" | "confirmed" | "completed" | "cancelled";

/** Fila de la tabla appointments, con campos opcionales de los JOIN. */
export interface Appointment {
  id: number;
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason: string | null;
  notes: string | null;
  created_at: string;
  /** Campo obtenido por JOIN, igual que doctor_name. */
  patient_name?: string;
  doctor_name?: string;
}

/** Datos para crear una cita. */
export interface CreateAppointmentDTO {
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes?: number;
  reason?: string;
}

/** Campos modificables de una cita. */
export interface UpdateAppointmentDTO {
  date_time?: string;
  duration_minutes?: number;
  status?: AppointmentStatus;
  reason?: string;
  notes?: string;
}
