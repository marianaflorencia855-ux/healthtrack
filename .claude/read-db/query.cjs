#!/usr/bin/env node
// Ejecuta UNA consulta SQL de solo lectura contra la base de datos del proyecto.
// Uso (el SQL llega por stdin):
//   node .claude/read-db/query.cjs <<'SQL'
//   SELECT ...
//   SQL
//
// Garantías de solo lectura, independientes entre sí:
//   1. La conexión se abre con readonly: true (SQLite rechaza cualquier escritura).
//   2. PRAGMA query_only = ON.
//   3. Solo se aceptan sentencias SELECT / WITH / EXPLAIN y una lista fija de PRAGMA de inspección.
//   4. Se rechaza toda sentencia que SQLite no marque como de solo lectura (stmt.readonly).

const path = require("path");
const fs = require("fs");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
const MAX_ROWS = 200;

// PRAGMA que solo leen. Los de la primera lista admiten un argumento entre paréntesis
// (nombre de tabla o índice); los de la segunda no admiten ninguno.
const PRAGMA_WITH_ARG = new Set([
  "table_info",
  "table_xinfo",
  "index_list",
  "index_info",
  "index_xinfo",
  "foreign_key_list",
  "foreign_key_check",
  "integrity_check",
  "quick_check",
]);
const PRAGMA_NO_ARG = new Set([
  "table_list",
  "database_list",
  "page_count",
  "page_size",
  "freelist_count",
  "journal_mode",
  "user_version",
  "foreign_keys",
  "compile_options",
  "foreign_key_check",
  "integrity_check",
  "quick_check",
]);

function fail(message) {
  console.error(`read-db: ${message}`);
  process.exit(1);
}

function stripLeadingComments(sql) {
  let s = sql;
  for (;;) {
    s = s.replace(/^\s+/, "");
    if (s.startsWith("--")) {
      const nl = s.indexOf("\n");
      s = nl === -1 ? "" : s.slice(nl + 1);
    } else if (s.startsWith("/*")) {
      const end = s.indexOf("*/");
      if (end === -1) return "";
      s = s.slice(end + 2);
    } else {
      return s;
    }
  }
}

function checkAllowed(sql) {
  const body = stripLeadingComments(sql);
  const keyword = (body.match(/^[A-Za-z]+/) || [""])[0].toUpperCase();

  if (keyword === "SELECT" || keyword === "WITH" || keyword === "EXPLAIN")
    return;

  if (keyword === "PRAGMA") {
    const m = body.match(
      /^PRAGMA\s+([A-Za-z_]+)\s*(\(\s*["'`\[]?[A-Za-z0-9_]+["'`\]]?\s*\))?\s*;?\s*$/i,
    );
    if (!m)
      fail(
        'PRAGMA no permitido o con formato no admitido. Solo PRAGMA de inspección, sin "=".',
      );
    const name = m[1].toLowerCase();
    const hasArg = Boolean(m[2]);
    if (hasArg && PRAGMA_WITH_ARG.has(name)) return;
    if (!hasArg && PRAGMA_NO_ARG.has(name)) return;
    fail(
      `PRAGMA ${name} no está en la lista de PRAGMA de solo lectura permitidos.`,
    );
  }

  fail(
    "solo se permiten sentencias SELECT, WITH, EXPLAIN y PRAGMA de inspección.",
  );
}

function main() {
  const sql = fs.readFileSync(0, "utf8").trim();
  if (!sql) fail("no se recibió ninguna consulta por stdin.");

  checkAllowed(sql);

  const dbPath = path.resolve(
    PROJECT_ROOT,
    process.env.DB_PATH || "healthtrack.db",
  );
  if (!fs.existsSync(dbPath)) fail(`no existe la base de datos en ${dbPath}`);

  const Database = require(
    path.join(PROJECT_ROOT, "node_modules", "better-sqlite3"),
  );
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });

  try {
    db.pragma("query_only = ON");

    // prepare() lanza un error si el texto contiene más de una sentencia.
    const stmt = db.prepare(sql);
    if (!stmt.readonly)
      fail(
        "la sentencia modifica la base de datos; este agente es de solo lectura.",
      );
    if (!stmt.reader)
      fail("la sentencia no devuelve filas; solo se permiten consultas.");

    const rows = [];
    let total = 0;
    for (const row of stmt.iterate()) {
      total++;
      if (rows.length < MAX_ROWS) rows.push(row);
    }

    console.log(JSON.stringify(rows, null, 2));
    console.log(
      total > MAX_ROWS
        ? `-- ${total} filas en total; se muestran las primeras ${MAX_ROWS}. Agrega o limita la consulta para ver el resto.`
        : `-- ${total} fila(s)`,
    );
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  } finally {
    db.close();
  }
}

main();
