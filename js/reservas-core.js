// Cabalgatas por el parque · lógica compartida del sistema de reservas.
//
// Este archivo lo usan la página (en el navegador) y el servidor (Google Apps Script),
// así que no usa módulos ni nada propio del navegador. En Apps Script va copiado
// tal cual en un archivo llamado "core" (ver apps-script/LEEME.md).
//
// Reglas del cupo:
// - Cada día tiene dos turnos de cabalgata: mañana ("m") y tarde ("t").
// - Mañana de campo usa el turno mañana, Tarde de campo el de la tarde y
//   Día completo usa los dos.
// - Una solicitud pendiente no ocupa lugar: los caballos se ocupan recién
//   cuando la reserva se acepta.

var ReservasCore = (function () {
  var PLANES = {
    "Mañana de campo": { turnos: ["m"], detalle: "Desayuno, cabalgata de 2 h y almuerzo" },
    "Tarde de campo": { turnos: ["t"], detalle: "Almuerzo, cabalgata de 2 h y merienda" },
    "Día completo": { turnos: ["m", "t"], detalle: "Desayuno, cabalgata, almuerzo, segunda cabalgata y merienda" }
  };
  var TURNOS = { m: "Mañana", t: "Tarde" };
  var MENUS = ["Asado", "Empanadas"];
  var NIVELES = ["Nunca monté", "Monté alguna vez", "Tengo experiencia", "Grupo mixto"];
  var DIETAS = ["vegetarianos", "celíacos (sin TACC)"];
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var HORIZONTE_DIAS = 120; // hasta cuántos días adelante se puede reservar
  var MAX_RANGO = 62;       // días máximos por consulta de disponibilidad
  var LIMITES = { adultos: [1, 60], ninos: [0, 40] };
  var ESTADOS = ["pendiente", "aceptada", "rechazada"];

  function fail(mensaje, code) {
    var e = new Error(mensaje);
    e.code = code || "invalido";
    throw e;
  }

  /* ---------- Fechas (siempre como texto AAAA-MM-DD) ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseIso(s) {
    var p = String(s).split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function esIso(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && iso(parseIso(s)) === s; }
  function sumarDias(s, n) { var d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); }
  function diaSemana(s) { return parseIso(s).getDay(); }
  function primeraFecha(hoy) { return sumarDias(hoy, 1); }
  function ultimaFecha(hoy) { return sumarDias(hoy, HORIZONTE_DIAS); }

  function formatearFecha(s) {
    var d = parseIso(s);
    var txt = DIAS[d.getDay()] + " " + d.getDate() + " de " + MESES[d.getMonth()] + " de " + d.getFullYear();
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }

  function formatearPesos(n) {
    var entero = Math.round(Number(n) || 0);
    return "$ " + String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function plural(n, uno, muchos) { return n + " " + (n === 1 ? uno : muchos); }
  function describirPersonas(adultos, ninos) {
    var txt = plural(adultos, "adulto", "adultos");
    if (ninos > 0) txt += " + " + plural(ninos, "niño", "niños");
    return txt;
  }

  /* ---------- Configuración ---------- */
  function configPorDefecto() {
    var caballos = [];
    for (var i = 0; i < 7; i++) caballos.push({ m: 0, t: 0 });
    var senas = {};
    Object.keys(PLANES).forEach(function (p) { senas[p] = { adulto: 0, nino: 0 }; });
    return {
      caballos: caballos,        // índice 0 = domingo … 6 = sábado
      excepciones: {},           // { "2027-01-01": { m: 0, t: 0 } }
      senas: senas,              // seña por persona, según plan
      ninosOcupanCaballo: true,
      instruccionesPago: "",
      emailAvisos: ""
    };
  }

  function entero(v, min, max) {
    var n = Math.floor(Number(v));
    if (!isFinite(n)) n = min;
    return Math.min(max, Math.max(min, n));
  }

  function normalizarConfig(cfg) {
    var base = configPorDefecto();
    cfg = cfg || {};
    var caballos = Array.isArray(cfg.caballos) ? cfg.caballos : [];
    base.caballos = base.caballos.map(function (d, i) {
      var c = caballos[i] || {};
      return { m: entero(c.m, 0, 500), t: entero(c.t, 0, 500) };
    });
    var ex = cfg.excepciones || {};
    Object.keys(ex).sort().forEach(function (f) {
      var e = ex[f] || {};
      if (esIso(f)) base.excepciones[f] = { m: entero(e.m, 0, 500), t: entero(e.t, 0, 500) };
    });
    var senas = cfg.senas || {};
    Object.keys(PLANES).forEach(function (p) {
      var s = senas[p] || {};
      base.senas[p] = { adulto: entero(s.adulto, 0, 100000000), nino: entero(s.nino, 0, 100000000) };
    });
    base.ninosOcupanCaballo = cfg.ninosOcupanCaballo !== false;
    base.instruccionesPago = String(cfg.instruccionesPago || "").slice(0, 2000);
    base.emailAvisos = String(cfg.emailAvisos || "").trim().slice(0, 200);
    return base;
  }

  /* ---------- Cupo ---------- */
  function capacidad(cfg, fecha) {
    var ex = cfg.excepciones[fecha];
    if (ex) return { m: ex.m, t: ex.t };
    var c = cfg.caballos[diaSemana(fecha)];
    return { m: c.m, t: c.t };
  }

  function caballosNecesarios(cfg, adultos, ninos) {
    return adultos + (cfg.ninosOcupanCaballo ? ninos : 0);
  }

  // Caballos ocupados por las reservas aceptadas, agrupados por fecha y turno
  function indexarOcupacion(reservas, excluirId) {
    var occ = {};
    (reservas || []).forEach(function (r) {
      if (r.estado !== "aceptada" || r.id === excluirId || !PLANES[r.plan]) return;
      var dia = occ[r.fecha] || (occ[r.fecha] = { m: 0, t: 0 });
      PLANES[r.plan].turnos.forEach(function (t) { dia[t] += Number(r.caballos) || 0; });
    });
    return occ;
  }

  function libresCon(cfg, occ, fecha) {
    var cap = capacidad(cfg, fecha);
    var o = occ[fecha] || { m: 0, t: 0 };
    return { m: Math.max(0, cap.m - o.m), t: Math.max(0, cap.t - o.t) };
  }

  function entraCon(cfg, occ, fecha, plan, caballos) {
    var l = libresCon(cfg, occ, fecha);
    return PLANES[plan].turnos.every(function (t) { return l[t] >= caballos; });
  }

  function calcularSena(cfg, plan, adultos, ninos) {
    var s = cfg.senas[plan] || { adulto: 0, nino: 0 };
    return adultos * s.adulto + ninos * s.nino;
  }

  function validarPlanYPersonas(p) {
    if (!PLANES[p.plan]) fail("Elegí un itinerario válido.");
    var adultos = Math.floor(Number(p.adultos));
    var ninos = Math.floor(Number(p.ninos || 0));
    if (!(adultos >= LIMITES.adultos[0] && adultos <= LIMITES.adultos[1])) fail("La cantidad de adultos no es válida.");
    if (!(ninos >= LIMITES.ninos[0] && ninos <= LIMITES.ninos[1])) fail("La cantidad de niños no es válida.");
    return { plan: p.plan, adultos: adultos, ninos: ninos };
  }

  function rango(desde, hasta, hoy) {
    var min = primeraFecha(hoy);
    var max = ultimaFecha(hoy);
    desde = esIso(desde) && desde > min ? desde : min;
    hasta = esIso(hasta) && hasta < max ? hasta : max;
    if (hasta > sumarDias(desde, MAX_RANGO)) hasta = sumarDias(desde, MAX_RANGO);
    return { desde: desde, hasta: hasta };
  }

  // Fechas con lugar para un plan y una cantidad de personas (para el calendario público)
  function disponibilidad(cfg, reservas, params, hoy) {
    var p = validarPlanYPersonas(params || {});
    var r = rango(params.desde, params.hasta, hoy);
    var caballos = caballosNecesarios(cfg, p.adultos, p.ninos);
    var occ = indexarOcupacion(reservas);
    var fechas = [];
    for (var f = r.desde; f <= r.hasta; f = sumarDias(f, 1)) {
      if (entraCon(cfg, occ, f, p.plan, caballos)) fechas.push(f);
    }
    return {
      fechas: fechas,
      sena: calcularSena(cfg, p.plan, p.adultos, p.ninos),
      primera: primeraFecha(hoy),
      ultima: ultimaFecha(hoy)
    };
  }

  /* ---------- Solicitudes ---------- */
  function texto(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }

  function validarSolicitud(cfg, d, hoy) {
    d = d || {};
    var p = validarPlanYPersonas(d);
    var fecha = String(d.fecha || "");
    if (!esIso(fecha) || fecha < primeraFecha(hoy) || fecha > ultimaFecha(hoy)) fail("Elegí una fecha válida en el calendario.");
    var nombre = texto(d.nombre, 80);
    if (nombre.length < 2) fail("Contanos tu nombre y apellido.");
    var email = texto(d.email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail("Revisá tu email: lo usamos para mandarte la seña y la confirmación.");
    var telefono = String(d.telefono || "").replace(/\D/g, "");
    if (telefono.length < 8 || telefono.length > 15) fail("Revisá tu teléfono: tiene que tener entre 8 y 15 números.");
    var menu = MENUS.indexOf(d.menu) >= 0 ? d.menu : MENUS[0];
    var nivel = NIVELES.indexOf(d.nivel) >= 0 ? d.nivel : NIVELES[0];
    var dieta = (Array.isArray(d.dieta) ? d.dieta : []).filter(function (x) { return DIETAS.indexOf(x) >= 0; }).join(", ");
    var comentarios = String(d.comentarios || "").trim().slice(0, 1000);
    return {
      plan: p.plan, adultos: p.adultos, ninos: p.ninos, fecha: fecha,
      nombre: nombre, email: email, telefono: telefono,
      menu: menu, nivel: nivel, dieta: dieta, comentarios: comentarios
    };
  }

  function nuevoId() {
    return "R" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
  }

  function crearSolicitud(cfg, reservas, datos, hoy, ahoraIso) {
    var v = validarSolicitud(cfg, datos, hoy);
    var caballos = caballosNecesarios(cfg, v.adultos, v.ninos);
    if (!entraCon(cfg, indexarOcupacion(reservas), v.fecha, v.plan, caballos)) {
      fail("Ya no hay lugar para ese plan en la fecha elegida. Elegí otra fecha.", "sin_lugar");
    }
    return {
      id: nuevoId(), creada: ahoraIso, estado: "pendiente",
      fecha: v.fecha, plan: v.plan, adultos: v.adultos, ninos: v.ninos, caballos: caballos,
      sena: calcularSena(cfg, v.plan, v.adultos, v.ninos),
      nombre: v.nombre, email: v.email, telefono: v.telefono,
      menu: v.menu, nivel: v.nivel, dieta: v.dieta, comentarios: v.comentarios,
      resuelta: "", motivo: ""
    };
  }

  function buscar(reservas, id) {
    for (var i = 0; i < reservas.length; i++) if (reservas[i].id === id) return reservas[i];
    fail("No encontramos esa solicitud.", "no_existe");
  }

  // Al aceptar se vuelve a revisar el cupo: solo cuentan las reservas ya aceptadas
  function aceptar(cfg, reservas, id, hoy, ahoraIso) {
    var r = buscar(reservas, id);
    if (r.estado !== "pendiente") fail("Esta solicitud ya fue " + r.estado + ".", "estado");
    if (r.fecha < hoy) fail("La fecha de esta solicitud ya pasó.", "estado");
    if (!entraCon(cfg, indexarOcupacion(reservas, r.id), r.fecha, r.plan, Number(r.caballos))) {
      fail("Ya no hay lugar para este grupo en esa fecha: otra reserva ocupó los caballos.", "sin_lugar");
    }
    r.estado = "aceptada";
    r.resuelta = ahoraIso;
    return r;
  }

  function rechazar(reservas, id, motivo, ahoraIso) {
    var r = buscar(reservas, id);
    if (r.estado !== "pendiente") fail("Esta solicitud ya fue " + r.estado + ".", "estado");
    r.estado = "rechazada";
    r.resuelta = ahoraIso;
    r.motivo = String(motivo || "").trim().slice(0, 500);
    return r;
  }

  // Para el panel: a cada pendiente le indica si todavía entra
  function listar(cfg, reservas) {
    var occ = indexarOcupacion(reservas);
    return reservas.map(function (r) {
      var copia = {};
      Object.keys(r).forEach(function (k) { copia[k] = r[k]; });
      if (r.estado === "pendiente" && PLANES[r.plan]) copia.entra = entraCon(cfg, occ, r.fecha, r.plan, Number(r.caballos));
      return copia;
    });
  }

  // Para el calendario del panel: capacidad, ocupados y libres por turno
  function ocupacion(cfg, reservas, desde, hasta) {
    if (!esIso(desde) || !esIso(hasta) || hasta < desde) fail("Rango de fechas inválido.");
    if (hasta > sumarDias(desde, MAX_RANGO)) hasta = sumarDias(desde, MAX_RANGO);
    var occ = indexarOcupacion(reservas);
    var dias = {};
    for (var f = desde; f <= hasta; f = sumarDias(f, 1)) {
      var cap = capacidad(cfg, f);
      var o = occ[f] || { m: 0, t: 0 };
      dias[f] = { cap: cap, occ: { m: o.m, t: o.t }, excepcion: Boolean(cfg.excepciones[f]) };
    }
    return dias;
  }

  return {
    PLANES: PLANES, TURNOS: TURNOS, MENUS: MENUS, NIVELES: NIVELES, DIETAS: DIETAS, ESTADOS: ESTADOS,
    DIAS: DIAS, MESES: MESES, LIMITES: LIMITES, HORIZONTE_DIAS: HORIZONTE_DIAS,
    fail: fail, iso: iso, parseIso: parseIso, esIso: esIso, sumarDias: sumarDias, diaSemana: diaSemana,
    primeraFecha: primeraFecha, ultimaFecha: ultimaFecha,
    formatearFecha: formatearFecha, formatearPesos: formatearPesos, describirPersonas: describirPersonas,
    configPorDefecto: configPorDefecto, normalizarConfig: normalizarConfig,
    capacidad: capacidad, caballosNecesarios: caballosNecesarios, calcularSena: calcularSena,
    disponibilidad: disponibilidad, validarSolicitud: validarSolicitud,
    crearSolicitud: crearSolicitud, aceptar: aceptar, rechazar: rechazar,
    listar: listar, ocupacion: ocupacion
  };
})();
