/** Rol de un usuario. */
export type Role = "doctor" | "patient" | "admin";

/** Fila de la tabla users. */
export interface User {
  id: number;
  email: string;
  password_hash: string;
  role: Role;
  name: string;
  created_at: string;
}

/** Datos del usuario incluidos en el JWT. */
export interface TokenPayload {
  userId: number;
  email: string;
  role: Role;
  name: string;
}

/** Datos para registrar un usuario. */
export interface RegisterDTO {
  email: string;
  password: string;
  name: string;
  role: Role;
}

/** Credenciales de inicio de sesión. */
export interface LoginDTO {
  email: string;
  password: string;
}

/** Respuesta de registro e inicio de sesión. */
export interface AuthResponse {
  token: string;
  user: Omit<User, "password_hash">;
}
