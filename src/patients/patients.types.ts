/** Fila de la tabla patients, con campos opcionales de los JOIN. */
export interface Patient {
  id: number;
  user_id: number;
  date_of_birth: string;
  gender: "male" | "female" | "other" | null;
  blood_type: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-" | null;
  /** Array JSON serializado. */
  allergies: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  assigned_doctor_id: number | null;
  created_at: string;
  /** Campo obtenido por JOIN, igual que email y doctor_name. */
  name?: string;
  email?: string;
  doctor_name?: string;
}

/** Datos para crear un paciente. */
export interface CreatePatientDTO {
  user_id: number;
  date_of_birth: string;
  gender?: "male" | "female" | "other";
  blood_type?: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
  allergies?: string[];
  emergency_contact?: string;
  emergency_phone?: string;
  assigned_doctor_id?: number;
}

/** Campos modificables de un paciente. */
export interface UpdatePatientDTO {
  date_of_birth?: string;
  gender?: "male" | "female" | "other";
  blood_type?: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
  allergies?: string[];
  emergency_contact?: string;
  emergency_phone?: string;
  assigned_doctor_id?: number;
}
