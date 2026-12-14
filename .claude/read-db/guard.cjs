#!/usr/bin/env node
// Hook PreToolUse del agente read-db. Recibe por stdin el JSON de la llamada a Bash
// y solo deja pasar un comando con exactamente esta forma:
//
//   node .claude/read-db/query.cjs <<'SQL'
//   ...consulta...
//   SQL
//
// Cualquier otra cosa (otros programas, tuberías, redirecciones, comandos
// encadenados, variables de entorno delante) se bloquea con código de salida 2.
// Ante cualquier duda o error, bloquea.

const FIRST_LINE = "node .claude/read-db/query.cjs <<'SQL'";
const TERMINATOR = "SQL";

function block(reason) {
  console.error(
    `Bloqueado por el hook de read-db: ${reason}\n` +
      "Este agente solo puede ejecutar consultas de solo lectura con esta forma exacta:\n" +
      `${FIRST_LINE}\nSELECT ...\n${TERMINATOR}`,
  );
  process.exit(2);
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    block("no se pudo leer la llamada a la herramienta.");
  }

  if (input.tool_name !== "Bash")
    block(`herramienta no permitida: ${input.tool_name}.`);

  const toolInput = input.tool_input || {};
  if (toolInput.run_in_background)
    block("no se permiten comandos en segundo plano.");

  const command = toolInput.command;
  if (typeof command !== "string") block("la llamada no contiene un comando.");
  if (command.includes("\r") || command.includes("\0"))
    block("el comando contiene caracteres de control.");

  const lines = command.replace(/\n+$/, "").split("\n");
  if (lines.length < 3) block("falta la consulta o el cierre del heredoc.");
  if (lines[0] !== FIRST_LINE)
    block("la primera línea no es la invocación permitida.");
  if (lines[lines.length - 1] !== TERMINATOR)
    block(`la última línea debe ser exactamente ${TERMINATOR}.`);

  // Una línea intermedia igual al terminador cerraría el heredoc antes de tiempo
  // y lo que siguiera se ejecutaría como comandos de shell.
  for (const line of lines.slice(1, -1)) {
    if (line.trim() === TERMINATOR)
      block(`ninguna línea de la consulta puede ser solo "${TERMINATOR}".`);
  }

  process.exit(0);
});
