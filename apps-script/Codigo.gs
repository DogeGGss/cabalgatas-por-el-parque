/**
 * Cabalgatas por el parque · servidor del sistema de reservas (Google Apps Script)
 *
 * Guarda las solicitudes en la hoja "Reservas" de la planilla donde está instalado,
 * calcula el cupo de caballos por turno y manda los mails de aviso.
 * Necesita también el archivo "core" con el contenido de js/reservas-core.js.
 * Instrucciones de instalación: apps-script/LEEME.md
 *
 * Propiedades del script (Configuración del proyecto → Propiedades del script):
 *   ADMIN_PASSWORD  contraseña del panel de administración (obligatoria)
 *   TOKEN_SECRET    se crea sola al ejecutar configurar()
 *   CONFIG          caballos, excepciones, precios y seña; se edita desde el panel
 *
 * La columna "personas" guarda, en formato JSON, nombre, DNI, menú, experiencia
 * y alimentación de cada persona del grupo. Con eso el panel arma el registro de
 * quién vino y cuántas veces.
 */

var HOJA_RESERVAS = "Reservas";
var COLUMNAS = ["id", "creada", "estado", "fecha", "plan", "adultos", "ninos", "caballos", "total", "sena",
  "nombre", "email", "telefono", "personas", "comentarios", "resuelta", "motivo"];
var NUMERICAS = ["adultos", "ninos", "caballos", "total", "sena"];
var JSON_COLS = ["personas"];
var TOKEN_HORAS = 12;
var URL_PANEL = "https://dogeggss.github.io/cabalgatas-por-el-parque/admin.html";
var WHATSAPP_TXT = "11 6862-8703";
var NOMBRE_REMITENTE = "Cabalgatas por el parque";

/* ---------- Entrada ---------- */
function doGet() {
  return respuesta({ ok: true, servicio: "Reservas Cabalgatas por el parque" });
}

function doPost(e) {
  var res;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    res = manejar(body);
  } catch (err) {
    if (!err.code) console.error(err && err.stack ? err.stack : err);
    res = { ok: false, error: err.code ? err.message : "Error inesperado del servidor. Probá de nuevo en un rato.", code: err.code || "error" };
  }
  return respuesta(res);
}

function respuesta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function manejar(b) {
  switch (b.action) {
    case "precios":
      return conOk(ReservasCore.preciosPublicos(leerConfig()));
    case "disponibilidad":
      return conOk(ReservasCore.disponibilidad(leerConfig(), leerReservas(), b, hoy()));
    case "solicitar":
      return solicitar(b.datos || {});
    case "login":
      return login(b.password);
    case "listar":
      exigirToken(b.token);
      return { ok: true, reservas: ReservasCore.listar(leerConfig(), leerReservas()) };
    case "aceptar":
      exigirToken(b.token);
      return aceptar(String(b.id || ""));
    case "rechazar":
      exigirToken(b.token);
      return rechazar(String(b.id || ""), b.motivo);
    case "leerConfig":
      exigirToken(b.token);
      return { ok: true, config: leerConfig() };
    case "guardarConfig":
      exigirToken(b.token);
      return guardarConfig(b.config);
    case "ocupacion":
      exigirToken(b.token);
      return { ok: true, dias: ReservasCore.ocupacion(leerConfig(), leerReservas(), b.desde, b.hasta) };
    default:
      ReservasCore.fail("Acción desconocida.");
  }
}

function conOk(obj) { obj.ok = true; return obj; }
function hoy() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd"); }
function ahora() { return new Date().toISOString(); }
function prop(nombre) { return PropertiesService.getScriptProperties().getProperty(nombre); }

/* ---------- Solicitudes ---------- */
function solicitar(datos) {
  if (datos.sitio) return { ok: true, id: "", total: 0, sena: 0, email: "" }; // trampa para robots
  var cfg = leerConfig();
  var r, reservas;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    reservas = leerReservas();
    r = ReservasCore.crearSolicitud(cfg, reservas, datos, hoy(), ahora());
    agregarReserva(r);
  } finally {
    lock.releaseLock();
  }
  avisarNuevaSolicitud(cfg, r, reservas);
  return { ok: true, id: r.id, total: r.total, sena: r.sena, email: r.email };
}

function aceptar(id) {
  var cfg = leerConfig();
  var r;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var reservas = leerReservas();
    r = ReservasCore.aceptar(cfg, reservas, id, hoy(), ahora());
    actualizarReserva(r);
  } finally {
    lock.releaseLock();
  }
  avisarAceptada(cfg, r);
  return { ok: true, reserva: r };
}

function rechazar(id, motivo) {
  var cfg = leerConfig();
  var r;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var reservas = leerReservas();
    r = ReservasCore.rechazar(reservas, id, motivo, ahora());
    actualizarReserva(r);
  } finally {
    lock.releaseLock();
  }
  avisarRechazada(cfg, r);
  return { ok: true, reserva: r };
}

/* ---------- Configuración ---------- */
function leerConfig() {
  var raw = prop("CONFIG");
  return ReservasCore.normalizarConfig(raw ? JSON.parse(raw) : {});
}

function guardarConfig(config) {
  var c = ReservasCore.normalizarConfig(config);
  var h = hoy();
  Object.keys(c.excepciones).forEach(function (f) { if (f < h) delete c.excepciones[f]; });
  PropertiesService.getScriptProperties().setProperty("CONFIG", JSON.stringify(c));
  return { ok: true, config: c };
}

/* ---------- Acceso al panel ---------- */
function firmar(texto) {
  var secreto = prop("TOKEN_SECRET");
  if (!secreto) ReservasCore.fail("Falta ejecutar la función configurar() en Apps Script.", "config");
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(texto, secreto));
}

function login(password) {
  var real = prop("ADMIN_PASSWORD");
  if (!real) ReservasCore.fail("Falta definir la contraseña del panel (ADMIN_PASSWORD) en Apps Script.", "config");
  Utilities.sleep(500); // frena a quien pruebe contraseñas al azar
  if (String(password || "") !== real) ReservasCore.fail("Contraseña incorrecta.", "auth");
  var vence = String(Date.now() + TOKEN_HORAS * 3600 * 1000);
  return { ok: true, token: vence + "." + firmar(vence) };
}

function exigirToken(token) {
  var partes = String(token || "").split(".");
  if (partes.length !== 2 || Number(partes[0]) < Date.now() || firmar(partes[0]) !== partes[1]) {
    ReservasCore.fail("La sesión venció. Volvé a entrar con la contraseña.", "auth");
  }
}

/* ---------- Planilla ---------- */
function hojaReservas() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var h = ss.getSheetByName(HOJA_RESERVAS);
  if (!h) {
    h = ss.insertSheet(HOJA_RESERVAS);
    h.getRange(1, 1, h.getMaxRows(), COLUMNAS.length).setNumberFormat("@");
    h.getRange(1, 1, 1, COLUMNAS.length).setValues([COLUMNAS]).setFontWeight("bold");
    h.setFrozenRows(1);
  }
  return h;
}

function leerReservas() {
  var h = hojaReservas();
  var n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, COLUMNAS.length).getValues()
    .filter(function (fila) { return fila[0]; })
    .map(function (fila) {
      var r = {};
      COLUMNAS.forEach(function (c, i) {
        var v = fila[i];
        if (v instanceof Date) v = Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
        if (JSON_COLS.indexOf(c) >= 0) {
          try { v = JSON.parse(String(v).replace(/^'/, "") || "[]"); } catch (err) { v = []; }
          r[c] = v;
        } else {
          r[c] = NUMERICAS.indexOf(c) >= 0 ? Number(v) || 0 : String(v);
        }
      });
      return r;
    });
}

// Evita que la planilla interprete como fórmula un texto que empieza con = + - @
function celda(v) {
  var s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function agregarReserva(r) {
  var h = hojaReservas();
  var fila = h.getLastRow() + 1;
  h.getRange(fila, 1, 1, COLUMNAS.length).setNumberFormat("@")
    .setValues([COLUMNAS.map(function (c) { return celda(r[c]); })]);
}

function actualizarReserva(r) {
  var h = hojaReservas();
  var n = h.getLastRow();
  var ids = h.getRange(2, 1, Math.max(1, n - 1), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === r.id) {
      h.getRange(i + 2, 1, 1, COLUMNAS.length).setValues([COLUMNAS.map(function (c) { return celda(r[c]); })]);
      return;
    }
  }
  ReservasCore.fail("No encontramos esa solicitud en la planilla.", "no_existe");
}

/* ---------- Mails ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function detalleHtml(r) {
  var filas = [
    ["Plan", r.plan + " (" + ReservasCore.PLANES[r.plan].detalle.toLowerCase() + ")"],
    ["Fecha", ReservasCore.formatearFecha(r.fecha)],
    ["Personas", ReservasCore.describirPersonas(Number(r.adultos), Number(r.ninos))],
    ["Almuerzo", ReservasCore.describirMenus(r.personas)]
  ];
  if (Number(r.total) > 0) filas.push(["Total", ReservasCore.formatearPesos(r.total)]);
  if (r.comentarios) filas.push(["Comentarios", r.comentarios]);
  return '<table style="border-collapse:collapse;font-size:15px">' + filas.map(function (f) {
    return '<tr><td style="padding:4px 16px 4px 0;color:#6e5d4e">' + esc(f[0]) + '</td><td style="padding:4px 0"><strong>' + esc(f[1]) + "</strong></td></tr>";
  }).join("") + "</table>";
}

// Lista de personas. Con "fichas" (registro por DNI) agrega cuántas veces vino cada una.
function personasHtml(r, fichas) {
  var th = 'style="text-align:left;padding:6px 10px 6px 0;color:#6e5d4e;font-size:12px;text-transform:uppercase"';
  var td = 'style="padding:6px 10px 6px 0;border-top:1px solid #efe3cf;vertical-align:top"';
  var cab = ["Nombre", "DNI", "Menú", "Experiencia", "Alimentación"];
  if (fichas) cab.push("Visitas");
  var filas = (r.personas || []).map(function (p) {
    var celdas = [p.nombre + (p.nino ? " (niño)" : ""), p.dni, p.menu, p.nivel, ReservasCore.describirDieta(p) || "—"];
    if (fichas) {
      var a = ReservasCore.antecedentes(fichas[p.dni], r.id);
      celdas.push(a.fue ? "Vino " + a.fue + (a.fue === 1 ? " vez" : " veces") + " (última: " + ReservasCore.formatearFechaCorta(a.ultima) + ")" : "Primera vez");
    }
    return "<tr>" + celdas.map(function (c) { return "<td " + td + ">" + esc(c) + "</td>"; }).join("") + "</tr>";
  }).join("");
  return '<table style="border-collapse:collapse;font-size:14px;margin:12px 0"><tr>' +
    cab.map(function (c) { return "<th " + th + ">" + esc(c) + "</th>"; }).join("") + "</tr>" + filas + "</table>";
}

function indiceFichas(reservas) {
  var porDni = {};
  ReservasCore.registro(reservas, hoy()).forEach(function (f) { porDni[f.dni] = f; });
  return porDni;
}

function plantilla(titulo, cuerpo) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;color:#2a1e16;max-width:560px;line-height:1.5">' +
    '<h2 style="font-family:Georgia,serif;color:#5c331b">' + esc(titulo) + "</h2>" + cuerpo +
    '<p style="color:#6e5d4e;font-size:13px;margin-top:28px">Cabalgatas por el parque · Parque Pereyra Iraola · WhatsApp ' + esc(WHATSAPP_TXT) + "</p></div>";
}

function enviar(para, asunto, html, responderA) {
  if (!para) return;
  var opciones = { to: para, subject: asunto, htmlBody: html, name: NOMBRE_REMITENTE };
  if (responderA) opciones.replyTo = responderA;
  try {
    MailApp.sendEmail(opciones);
  } catch (err) {
    console.error("No se pudo mandar el mail a " + para + ": " + err);
  }
}

function avisarNuevaSolicitud(cfg, r, reservas) {
  var sena = Number(r.sena) > 0 ? ReservasCore.formatearPesos(r.sena) : "a definir";
  var fichas = indiceFichas(reservas || []);
  var vinieron = (r.personas || []).filter(function (p) { return fichas[p.dni]; }).length;
  enviar(cfg.emailAvisos,
    "Nueva solicitud: " + r.plan + " · " + ReservasCore.formatearFecha(r.fecha),
    plantilla("Nueva solicitud de reserva",
      "<p><strong>" + esc(r.nombre) + "</strong> pidió una reserva. Seña calculada: <strong>" + esc(sena) + "</strong>." +
      (vinieron ? " " + vinieron + " de " + r.personas.length + " personas ya vinieron antes." : " Todos vienen por primera vez.") + "</p>" +
      detalleHtml(r) + personasHtml(r, fichas) +
      "<p>Email: " + esc(r.email) + "<br>Teléfono: " + esc(r.telefono) + "</p>" +
      '<p><a href="' + URL_PANEL + '" style="display:inline-block;background:#8a4f2a;color:#fbf7f0;padding:10px 18px;border-radius:999px;text-decoration:none">Abrir el panel para aceptarla o rechazarla</a></p>'));

  var pago = Number(r.sena) > 0
    ? "<p>Para confirmar tu reserva, aboná la seña de <strong>" + esc(ReservasCore.formatearPesos(r.sena)) + "</strong> (" + cfg.senaPorcentaje + "% del total de " + esc(ReservasCore.formatearPesos(r.total)) + ").</p>"
    : "<p>En breve te indicamos el monto de la seña para confirmar tu reserva.</p>";
  if (cfg.instruccionesPago) pago += "<p>" + esc(cfg.instruccionesPago).replace(/\n/g, "<br>") + "</p>";
  enviar(r.email,
    "Recibimos tu solicitud de reserva · Cabalgatas por el parque",
    plantilla("¡Hola, " + r.nombre.split(" ")[0] + "! Recibimos tu solicitud",
      detalleHtml(r) + personasHtml(r) + pago +
      "<p>Tu reserva queda confirmada cuando recibimos la seña. Te avisamos por mail.</p>"),
    cfg.emailAvisos);
}

function avisarAceptada(cfg, r) {
  enviar(r.email,
    "¡Tu reserva está confirmada! · Cabalgatas por el parque",
    plantilla("¡Tu reserva está confirmada!",
      "<p>Hola, " + esc(r.nombre.split(" ")[0]) + ". Ya tenés tu lugar para este día:</p>" + detalleHtml(r) + personasHtml(r) +
      "<p>Antes de la fecha te pasamos el punto exacto de encuentro en el Parque Pereyra Iraola. Para cualquier consulta, escribinos por WhatsApp al " + esc(WHATSAPP_TXT) + ".</p>"),
    cfg.emailAvisos);
}

function avisarRechazada(cfg, r) {
  var motivo = r.motivo ? "<p>" + esc(r.motivo) + "</p>" : "";
  enviar(r.email,
    "No pudimos confirmar tu reserva · Cabalgatas por el parque",
    plantilla("No pudimos confirmar tu reserva",
      "<p>Hola, " + esc(r.nombre.split(" ")[0]) + ". Lamentablemente no pudimos confirmar esta solicitud:</p>" + detalleHtml(r) + motivo +
      "<p>Si querés, buscá otra fecha en la página o escribinos por WhatsApp al " + esc(WHATSAPP_TXT) + ".</p>"),
    cfg.emailAvisos);
}

/* ---------- Instalación ---------- */
// Ejecutar una vez desde el editor de Apps Script (botón "Ejecutar")
function configurar() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("TOKEN_SECRET")) props.setProperty("TOKEN_SECRET", Utilities.getUuid() + Utilities.getUuid());
  if (!props.getProperty("CONFIG")) props.setProperty("CONFIG", JSON.stringify(ReservasCore.configPorDefecto()));
  hojaReservas();
  MailApp.getRemainingDailyQuota(); // pide el permiso para mandar mails
  Logger.log(props.getProperty("ADMIN_PASSWORD")
    ? "Listo. Ya podés implementar la aplicación web."
    : "Listo, pero falta agregar la propiedad ADMIN_PASSWORD con la contraseña del panel.");
}
