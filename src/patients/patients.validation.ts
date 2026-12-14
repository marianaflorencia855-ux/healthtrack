/**
 * Valida el formato de un teléfono (emergency_phone).
 * undefined y null son válidos (campo opcional; null borra el valor). En otro caso debe ser un
 * texto no vacío con solo dígitos, espacios, '-', '.', '(', ')' y un '+' inicial opcional,
 * con entre 7 y 15 dígitos.
 *
 * @param value Valor recibido en el body
 * @returns null si es válido, o el mensaje de error
 */
export function validatePhone(value: unknown): string | null {
  const error = "Invalid emergency_phone format";
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return error;

  const phone = value.trim();
  if (phone === "") return error;
  if (!/^\+?[\d\s\-.()]+$/.test(phone)) return error;

  const digits = phone.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return error;

  return null;
}

/**
 * Valida el body de creación de un paciente.
 *
 * @param body Body de la petición
 * @returns null si es válido, o el primer mensaje de error
 */
export function validateCreatePatient(
  body: Record<string, unknown>,
): string | null {
  if (!body.user_id) return "user_id is required";
  if (!body.date_of_birth) return "date_of_birth is required";

  const dobRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (
    typeof body.date_of_birth !== "string" ||
    !dobRegex.test(body.date_of_birth)
  ) {
    return "date_of_birth must be in YYYY-MM-DD format";
  }

  const validGenders = ["male", "female", "other"];
  if (body.gender && !validGenders.includes(body.gender as string)) {
    return "gender must be male, female or other";
  }

  const validBloodTypes = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
  if (body.blood_type && !validBloodTypes.includes(body.blood_type as string)) {
    return "invalid blood_type";
  }

  if (body.emergency_phone !== undefined) {
    const phoneError = validatePhone(body.emergency_phone);
    if (phoneError) return phoneError;
  }

  return null;
}

/**
 * Valida el body de actualización de un paciente.
 *
 * @param body Body de la petición
 * @returns null si es válido, o el primer mensaje de error
 */
export function validateUpdatePatient(
  body: Record<string, unknown>,
): string | null {
  if (body.date_of_birth) {
    const dobRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (
      typeof body.date_of_birth !== "string" ||
      !dobRegex.test(body.date_of_birth)
    ) {
      return "date_of_birth must be in YYYY-MM-DD format";
    }
  }

  const validGenders = ["male", "female", "other"];
  if (body.gender && !validGenders.includes(body.gender as string)) {
    return "gender must be male, female or other";
  }

  const validBloodTypes = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
  if (body.blood_type && !validBloodTypes.includes(body.blood_type as string)) {
    return "invalid blood_type";
  }

  if (body.emergency_phone !== undefined) {
    const phoneError = validatePhone(body.emergency_phone);
    if (phoneError) return phoneError;
  }

  return null;
}
