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
//
// Precios: cada persona paga según el plan y el menú que elige (adulto o niño).
// La seña es un porcentaje del total del grupo.
//
// Personas: para el seguro se pide nombre y DNI de cada una. Con el DNI se arma
// el registro de quién vino y cuántas veces, aunque cada vez venga con otro grupo.

var ReservasCore = (function () {
  var PLANES = {
    "Mañana de campo": { turnos: ["m"], detalle: "Desayuno, cabalgata de 2 h y almuerzo" },
    "Tarde de campo": { turnos: ["t"], detalle: "Almuerzo, cabalgata de 2 h y merienda" },
    "Día completo": { turnos: ["m", "t"], detalle: "Desayuno, cabalgata, almuerzo, segunda cabalgata y merienda" }
  };
  var TURNOS = { m: "Mañana", t: "Tarde" };
  var MENUS = ["Asado", "Empanadas"];
  var NIVELES = ["Nunca monté", "Monté alguna vez", "Tengo experiencia"];
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var HORIZONTE_DIAS = 120; // hasta cuántos días adelante se puede reservar
  var MAX_RANGO = 62;       // días máximos por consulta de disponibilidad
  var LIMITES = { adultos: [1, 60], ninos: [0, 40] };
  var ESTADOS = ["pendiente", "aceptada", "rechazada"];
  var MAX_PRECIO = 100000000;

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
  function formatearFechaCorta(s) {
    var d = parseIso(s);
    return d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear();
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

  // "3 de asado · 1 de empanadas"
  function describirMenus(personas) {
    var cuenta = {};
    (personas || []).forEach(function (p) { cuenta[p.menu] = (cuenta[p.menu] || 0) + 1; });
    return MENUS.filter(function (m) { return cuenta[m]; })
      .map(function (m) { return cuenta[m] + " de " + m.toLowerCase(); }).join(" · ");
  }

  function describirDieta(p) {
    var d = [];
    if (p.vegetariano) d.push("vegetariano");
    if (p.celiaco) d.push("celíaco");
    var txt = d.join(" y ");
    return txt ? txt.charAt(0).toUpperCase() + txt.slice(1) : "";
  }

  /* ---------- Configuración ---------- */
  function preciosVacios() {
    var precios = {};
    Object.keys(PLANES).forEach(function (p) {
      precios[p] = {};
      MENUS.forEach(function (m) { precios[p][m] = { adulto: 0, nino: 0 }; });
    });
    return precios;
  }

  function configPorDefecto() {
    var caballos = [];
    for (var i = 0; i < 7; i++) caballos.push({ m: 0, t: 0 });
    return {
      caballos: caballos,        // índice 0 = domingo … 6 = sábado
      excepciones: {},           // { "2027-01-01": { m: 0, t: 0 } }
      precios: preciosVacios(),  // { plan: { menú: { adulto, nino } } }, por persona
      senaPorcentaje: 30,        // la seña es este porcentaje del total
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
    var precios = cfg.precios || {};
    Object.keys(PLANES).forEach(function (p) {
      var pp = precios[p] || {};
      MENUS.forEach(function (m) {
        var v = pp[m] || {};
        base.precios[p][m] = { adulto: entero(v.adulto, 0, MAX_PRECIO), nino: entero(v.nino, 0, MAX_PRECIO) };
      });
    });
    base.senaPorcentaje = cfg.senaPorcentaje == null ? 30 : entero(cfg.senaPorcentaje, 0, 100);
    base.ninosOcupanCaballo = cfg.ninosOcupanCaballo !== false;
    base.instruccionesPago = String(cfg.instruccionesPago || "").slice(0, 2000);
    base.emailAvisos = String(cfg.emailAvisos || "").trim().slice(0, 200);
    return base;
  }

  // Lo único de la configuración que ve la página pública
  function preciosPublicos(cfg) {
    return { precios: cfg.precios, senaPorcentaje: cfg.senaPorcentaje };
  }

  /* ---------- Precios ---------- */
  function precioPersona(cfg, plan, menu, nino) {
    var p = (cfg.precios[plan] || {})[menu];
    return p ? (nino ? p.nino : p.adulto) : 0;
  }

  // Total del grupo (cada persona según su menú) y seña. Si falta algún precio, quedan en 0 ("a confirmar").
  function calcularImporte(cfg, plan, personas) {
    var total = 0;
    var completo = (personas || []).length > 0;
    (personas || []).forEach(function (p) {
      var precio = precioPersona(cfg, plan, p.menu, p.nino);
      if (!precio) completo = false;
      total += precio;
    });
    if (!completo) return { total: 0, sena: 0 };
    return { total: total, sena: Math.round(total * cfg.senaPorcentaje / 100) };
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
    return { fechas: fechas, primera: primeraFecha(hoy), ultima: ultimaFecha(hoy) };
  }

  /* ---------- Personas ---------- */
  function texto(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }

  // DNI o pasaporte sin puntos, espacios ni guiones, en mayúsculas
  function normalizarDni(v) { return String(v == null ? "" : v).toUpperCase().replace(/[^0-9A-Z]/g, ""); }
  function dniValido(dni) { return /^[0-9A-Z]{6,12}$/.test(dni) && /\d/.test(dni); }

  // Los primeros "adultos" son adultos y el resto niños; la persona 1 es el contacto
  function validarPersonas(lista, adultos, ninos) {
    lista = Array.isArray(lista) ? lista : [];
    if (lista.length !== adultos + ninos) fail("Completá los datos de las " + (adultos + ninos) + " personas.");
    var vistos = {};
    return lista.map(function (p, i) {
      p = p || {};
      var nino = i >= adultos;
      var quien = nino ? "del niño " + (i - adultos + 1) : "del adulto " + (i + 1);
      var nombre = texto(p.nombre, 80);
      if (nombre.length < 3 || nombre.indexOf(" ") < 0) fail("Escribí nombre y apellido " + quien + ".");
      var dni = normalizarDni(p.dni);
      if (!dniValido(dni)) fail("Revisá el DNI " + quien + ".");
      if (vistos[dni]) fail("Hay dos personas con el mismo DNI (" + dni + ").");
      vistos[dni] = true;
      return {
        nombre: nombre,
        dni: dni,
        nino: nino,
        menu: MENUS.indexOf(p.menu) >= 0 ? p.menu : MENUS[0],
        nivel: NIVELES.indexOf(p.nivel) >= 0 ? p.nivel : NIVELES[0],
        vegetariano: p.vegetariano === true,
        celiaco: p.celiaco === true
      };
    });
  }

  /* ---------- Solicitudes ---------- */
  function validarSolicitud(cfg, d, hoy) {
    d = d || {};
    var p = validarPlanYPersonas(d);
    var fecha = String(d.fecha || "");
    if (!esIso(fecha) || fecha < primeraFecha(hoy) || fecha > ultimaFecha(hoy)) fail("Elegí una fecha válida en el calendario.");
    var personas = validarPersonas(d.personas, p.adultos, p.ninos);
    var email = texto(d.email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail("Revisá tu email: lo usamos para mandarte la seña y la confirmación.");
    var telefono = String(d.telefono || "").replace(/\D/g, "");
    if (telefono.length < 8 || telefono.length > 15) fail("Revisá tu teléfono: tiene que tener entre 8 y 15 números.");
    var comentarios = String(d.comentarios || "").trim().slice(0, 1000);
    return {
      plan: p.plan, adultos: p.adultos, ninos: p.ninos, fecha: fecha, personas: personas,
      nombre: personas[0].nombre, email: email, telefono: telefono, comentarios: comentarios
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
    var importe = calcularImporte(cfg, v.plan, v.personas);
    return {
      id: nuevoId(), creada: ahoraIso, estado: "pendiente",
      fecha: v.fecha, plan: v.plan, adultos: v.adultos, ninos: v.ninos, caballos: caballos,
      total: importe.total, sena: importe.sena,
      nombre: v.nombre, email: v.email, telefono: v.telefono,
      personas: v.personas, comentarios: v.comentarios,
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

  /* ---------- Registro de personas ---------- */
  // Arma, a partir de las reservas aceptadas, una ficha por DNI con cada salida:
  // la fecha, el plan y con quiénes vino esa vez. Las fechas anteriores a hoy
  // cuentan como "fue"; las de hoy en adelante, como próximas.
  function registro(reservas, hoy) {
    var porDni = {};
    (reservas || []).forEach(function (r) {
      if (r.estado !== "aceptada" || !Array.isArray(r.personas)) return;
      r.personas.forEach(function (p) {
        var dni = normalizarDni(p.dni);
        if (!dni) return;
        var ficha = porDni[dni] || (porDni[dni] = { dni: dni, nombre: p.nombre, visitas: [] });
        ficha.visitas.push({
          id: r.id, fecha: r.fecha, plan: r.plan, pasada: r.fecha < hoy, nombre: p.nombre,
          contacto: r.nombre,
          companeros: r.personas.filter(function (o) { return normalizarDni(o.dni) !== dni; }).map(function (o) { return o.nombre; }),
          nivel: p.nivel, vegetariano: p.vegetariano, celiaco: p.celiaco, nino: p.nino
        });
      });
    });
    return Object.keys(porDni).map(function (dni) {
      var f = porDni[dni];
      f.visitas.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
      return resumirFicha(f);
    }).sort(function (a, b) { return b.fue - a.fue || a.nombre.localeCompare(b.nombre); });
  }

  function resumirFicha(f) {
    var pasadas = f.visitas.filter(function (v) { return v.pasada; });
    var proximas = f.visitas.filter(function (v) { return !v.pasada; });
    // Nombre, nivel y alimentación: los que dio la última vez
    var ultimo = f.visitas[f.visitas.length - 1] || {};
    return {
      dni: f.dni,
      nombre: ultimo.nombre || f.nombre,
      fue: pasadas.length,
      ultima: pasadas.length ? pasadas[pasadas.length - 1].fecha : "",
      proximas: proximas.length,
      proxima: proximas.length ? proximas[0].fecha : "",
      nivel: ultimo.nivel || "",
      vegetariano: Boolean(ultimo.vegetariano),
      celiaco: Boolean(ultimo.celiaco),
      nino: Boolean(ultimo.nino),
      visitas: f.visitas
    };
  }

  // Antecedentes de una persona sin contar una reserva en particular (la que se está mirando)
  function antecedentes(ficha, excluirId) {
    if (!ficha) return { fue: 0, ultima: "", proximas: 0, proxima: "", visitas: [] };
    return resumirFicha({
      dni: ficha.dni, nombre: ficha.nombre,
      visitas: ficha.visitas.filter(function (v) { return v.id !== excluirId; })
    });
  }

  return {
    PLANES: PLANES, TURNOS: TURNOS, MENUS: MENUS, NIVELES: NIVELES, ESTADOS: ESTADOS,
    DIAS: DIAS, MESES: MESES, LIMITES: LIMITES, HORIZONTE_DIAS: HORIZONTE_DIAS,
    fail: fail, iso: iso, parseIso: parseIso, esIso: esIso, sumarDias: sumarDias, diaSemana: diaSemana,
    primeraFecha: primeraFecha, ultimaFecha: ultimaFecha,
    formatearFecha: formatearFecha, formatearFechaCorta: formatearFechaCorta, formatearPesos: formatearPesos,
    describirPersonas: describirPersonas, describirMenus: describirMenus, describirDieta: describirDieta,
    configPorDefecto: configPorDefecto, normalizarConfig: normalizarConfig, preciosPublicos: preciosPublicos,
    capacidad: capacidad, caballosNecesarios: caballosNecesarios,
    precioPersona: precioPersona, calcularImporte: calcularImporte,
    normalizarDni: normalizarDni, dniValido: dniValido,
    disponibilidad: disponibilidad, validarSolicitud: validarSolicitud,
    crearSolicitud: crearSolicitud, aceptar: aceptar, rechazar: rechazar,
    listar: listar, ocupacion: ocupacion,
    registro: registro, antecedentes: antecedentes
  };
})();
