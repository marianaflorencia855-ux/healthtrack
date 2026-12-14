import Database from "better-sqlite3";
import { config } from "../config";
import { runMigrations } from "./migrations";

let db: Database.Database | null = null;

/**
 * Devuelve la conexión compartida a SQLite; la crea y ejecuta las migraciones la primera vez.
 *
 * @returns Conexión a la base de datos
 */
export function getDb(): Database.Database {
  if (!db) {
    db = new Database(config.dbPath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    runMigrations(db);
  }
  return db;
}

/** Cierra la conexión compartida, si existe. */
export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

/**
 * Sustituye la conexión compartida (se usa en los tests).
 *
 * @param database Conexión a usar
 */
export function setDb(database: Database.Database): void {
  db = database;
}
