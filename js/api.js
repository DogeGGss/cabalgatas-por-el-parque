// Cabalgatas por el parque · conexión con el sistema de reservas.
// Habla con el servidor de Google Apps Script, o con un "modo demo" que guarda
// todo en este navegador para poder probar el circuito sin servidor.
var CPPApi = (function () {
  var Core = window.ReservasCore;
  var CFG = window.CPP_CONFIG || {};
  var DEMO_FLAG = "cpp-demo";
  var DEMO_CONFIG = "cpp-demo-config";
  var DEMO_RESERVAS = "cpp-demo-reservas";

  var storage = (function () {
    try { localStorage.setItem("cpp-test", "1"); localStorage.removeItem("cpp-test"); return localStorage; }
    catch (e) { return null; }
  })();

  function isRemote() { return Boolean(CFG.API_URL); }
  function demoPorDefecto() { return CFG.DEMO_POR_DEFECTO === true; }
  function isDemo() {
    return !isRemote() && Boolean(storage) && (demoPorDefecto() || storage.getItem(DEMO_FLAG) === "1");
  }
  function isEnabled() { return isRemote() || isDemo(); }

  /* ---------- Servidor (Apps Script) ---------- */
  async function call(action, payload) {
    var res;
    try {
      // Cuerpo como texto plano: así el navegador no hace la consulta previa de CORS
      res = await fetch(CFG.API_URL, { method: "POST", body: JSON.stringify(Object.assign({ action: action }, payload || {})) });
    } catch (e) {
      throw Object.assign(new Error("No pudimos conectarnos con el sistema de reservas. Probá de nuevo en un rato."), { code: "red" });
    }
    var data;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!data) throw Object.assign(new Error("El sistema de reservas respondió algo inesperado."), { code: "red" });
    if (!data.ok) throw Object.assign(new Error(data.error || "Algo salió mal."), { code: data.code || "error" });
    return data;
  }

  var remote = {
    disponibilidad: function (p) { return call("disponibilidad", p); },
    solicitar: function (datos) { return call("solicitar", { datos: datos }); },
    login: function (password) { return call("login", { password: password }); },
    listar: function (token) { return call("listar", { token: token }); },
    aceptar: function (token, id) { return call("aceptar", { token: token, id: id }); },
    rechazar: function (token, id, motivo) { return call("rechazar", { token: token, id: id, motivo: motivo }); },
    leerConfig: function (token) { return call("leerConfig", { token: token }); },
    guardarConfig: function (token, config) { return call("guardarConfig", { token: token, config: config }); },
    ocupacion: function (token, desde, hasta) { return call("ocupacion", { token: token, desde: desde, hasta: hasta }); }
  };

  /* ---------- Modo demo (datos solo en este navegador) ---------- */
  function hoy() { return Core.iso(new Date()); }
  function espera() { return new Promise(function (r) { setTimeout(r, 250); }); }
  function leer(clave, porDefecto) {
    try { var v = JSON.parse(storage.getItem(clave)); return v == null ? porDefecto : v; } catch (e) { return porDefecto; }
  }
  function guardar(clave, valor) { storage.setItem(clave, JSON.stringify(valor)); }

  function proximo(diaSemana, semanas) {
    var d = Core.parseIso(Core.primeraFecha(hoy()));
    while (d.getDay() !== diaSemana) d.setDate(d.getDate() + 1);
    d.setDate(d.getDate() + 7 * (semanas || 0));
    return Core.iso(d);
  }

  function sembrarDemo() {
    var cfg = Core.configPorDefecto();
    var porDia = [[12, 12], [0, 0], [0, 0], [6, 6], [6, 6], [10, 10], [12, 12]]; // domingo … sábado
    cfg.caballos = porDia.map(function (d) { return { m: d[0], t: d[1] }; });
    cfg.senas = {
      "Mañana de campo": { adulto: 10000, nino: 6000 },
      "Tarde de campo": { adulto: 10000, nino: 6000 },
      "Día completo": { adulto: 18000, nino: 10000 }
    };
    cfg.instruccionesPago = "Ejemplo: transferí la seña al alias que te indicamos y respondé este mail con el comprobante.";
    cfg.emailAvisos = "reservas@ejemplo.com";
    var sab = proximo(6), dom = proximo(0), sab2 = proximo(6, 1);
    var ahora = new Date().toISOString();
    function r(id, estado, fecha, plan, adultos, ninos, nombre, extra) {
      var caballos = Core.caballosNecesarios(cfg, adultos, ninos);
      return Object.assign({
        id: id, creada: ahora, estado: estado, fecha: fecha, plan: plan, adultos: adultos, ninos: ninos,
        caballos: caballos, sena: Core.calcularSena(cfg, plan, adultos, ninos),
        nombre: nombre, email: "ejemplo@correo.com", telefono: "1100000000",
        menu: "Asado", nivel: "Monté alguna vez", dieta: "", comentarios: "", resuelta: estado === "pendiente" ? "" : ahora, motivo: ""
      }, extra || {});
    }
    var reservas = [
      r("DEMO1", "aceptada", sab, "Día completo", 6, 2, "Grupo de ejemplo 1"),
      r("DEMO2", "aceptada", sab, "Mañana de campo", 4, 0, "Grupo de ejemplo 2", { menu: "Empanadas" }),
      r("DEMO3", "pendiente", sab, "Tarde de campo", 3, 0, "Grupo de ejemplo 3", { comentarios: "Festejamos un cumpleaños." }),
      r("DEMO4", "pendiente", sab, "Mañana de campo", 2, 0, "Grupo de ejemplo 4"),
      r("DEMO5", "pendiente", dom, "Día completo", 5, 1, "Grupo de ejemplo 5", { dieta: "vegetarianos" }),
      r("DEMO6", "aceptada", sab2, "Tarde de campo", 10, 0, "Grupo de ejemplo 6")
    ];
    guardar(DEMO_CONFIG, cfg);
    guardar(DEMO_RESERVAS, reservas);
  }

  function demoConfig() { return Core.normalizarConfig(leer(DEMO_CONFIG, null)); }
  function demoReservas() { return leer(DEMO_RESERVAS, []); }

  function enterDemo() {
    if (!storage) return false;
    storage.setItem(DEMO_FLAG, "1");
    if (!storage.getItem(DEMO_CONFIG)) sembrarDemo();
    return true;
  }
  function exitDemo() {
    if (!storage) return;
    [DEMO_FLAG, DEMO_CONFIG, DEMO_RESERVAS].forEach(function (k) { storage.removeItem(k); });
  }
  function resetDemo() { sembrarDemo(); }

  function aviso(para, que) {
    return "Modo demo: no se mandó ningún mail. En el sistema real le llegaría a " + (para || "quien administra") + " " + que + ".";
  }

  var demo = {
    disponibilidad: async function (p) {
      await espera();
      return Object.assign({ ok: true }, Core.disponibilidad(demoConfig(), demoReservas(), p, hoy()));
    },
    solicitar: async function (datos) {
      await espera();
      if (datos && datos.sitio) return { ok: true, id: "", sena: 0, email: "" }; // trampa para robots
      var cfg = demoConfig(), reservas = demoReservas();
      var r = Core.crearSolicitud(cfg, reservas, datos, hoy(), new Date().toISOString());
      reservas.push(r);
      guardar(DEMO_RESERVAS, reservas);
      return { ok: true, id: r.id, sena: r.sena, email: r.email, demoAviso: aviso(r.email, "el mail con la seña, y a quien administra el aviso de la nueva solicitud") };
    },
    login: async function () { await espera(); return { ok: true, token: "demo" }; },
    listar: async function () {
      await espera();
      return { ok: true, reservas: Core.listar(demoConfig(), demoReservas()) };
    },
    aceptar: async function (token, id) {
      await espera();
      var reservas = demoReservas();
      var r = Core.aceptar(demoConfig(), reservas, id, hoy(), new Date().toISOString());
      guardar(DEMO_RESERVAS, reservas);
      return { ok: true, reserva: r, demoAviso: aviso(r.email, "la confirmación de la reserva") };
    },
    rechazar: async function (token, id, motivo) {
      await espera();
      var reservas = demoReservas();
      var r = Core.rechazar(reservas, id, motivo, new Date().toISOString());
      guardar(DEMO_RESERVAS, reservas);
      return { ok: true, reserva: r, demoAviso: aviso(r.email, "el aviso de que no se pudo confirmar") };
    },
    leerConfig: async function () { await espera(); return { ok: true, config: demoConfig() }; },
    guardarConfig: async function (token, config) {
      await espera();
      var cfg = Core.normalizarConfig(config);
      guardar(DEMO_CONFIG, cfg);
      return { ok: true, config: cfg };
    },
    ocupacion: async function (token, desde, hasta) {
      await espera();
      return { ok: true, dias: Core.ocupacion(demoConfig(), demoReservas(), desde, hasta) };
    }
  };

  function backend() { return isRemote() ? remote : demo; }

  // Franja que avisa que se está usando el modo demo (en la página y en el panel)
  function mountDemoBar(opciones) {
    var o = opciones || {};
    var fijo = demoPorDefecto();
    var bar = document.createElement("div");
    bar.className = "demo-bar";
    bar.setAttribute("role", "status");
    bar.innerHTML = (fijo
      ? '<span><strong>Prototipo:</strong> las reservas son de prueba y quedan solo en este navegador.</span>'
      : '<span><strong>Modo demo:</strong> las reservas quedan guardadas solo en este navegador.</span>') +
      '<span class="demo-bar__actions">' +
      (o.enPanel ? '<a href="./#reservar">Probar una reserva</a>' : '<a href="admin.html">Ver el panel</a>') +
      '<button type="button">' + (fijo ? "Reiniciar datos de ejemplo" : "Salir del modo demo") + "</button></span>";
    bar.querySelector("button").addEventListener("click", function () {
      if (fijo) resetDemo(); else exitDemo();
      window.location.reload();
    });
    document.body.appendChild(bar);
    document.body.classList.add("has-demo-bar");
  }

  // Con el demo activado por defecto, cada visitante arranca con los datos de ejemplo
  if (isDemo() && !storage.getItem(DEMO_CONFIG)) sembrarDemo();

  var api = {
    isRemote: isRemote, isDemo: isDemo, isEnabled: isEnabled,
    enterDemo: enterDemo, exitDemo: exitDemo, resetDemo: resetDemo,
    mountDemoBar: mountDemoBar,
    whatsapp: CFG.WHATSAPP || ""
  };
  ["disponibilidad", "solicitar", "login", "listar", "aceptar", "rechazar", "leerConfig", "guardarConfig", "ocupacion"].forEach(function (m) {
    api[m] = function () {
      if (!isEnabled()) return Promise.reject(Object.assign(new Error("El sistema de reservas no está conectado."), { code: "off" }));
      var b = backend();
      return b[m].apply(b, arguments);
    };
  });
  return api;
})();
