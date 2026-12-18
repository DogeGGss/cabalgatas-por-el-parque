// Cabalgatas por el parque · conexión con el sistema de reservas.
// Habla con el servidor de Google Apps Script. Mientras no haya servidor
// (API_URL vacía en js/config.js), funciona como prototipo: guarda todo en
// este navegador, con datos de ejemplo, y no manda mails.
var CPPApi = (function () {
  var Core = window.ReservasCore;
  var CFG = window.CPP_CONFIG || {};
  var DEMO_VERSION = "2"; // subir si cambia la forma de los datos de ejemplo
  var K_VERSION = "cpp-demo-version";
  var K_CONFIG = "cpp-demo-config";
  var K_RESERVAS = "cpp-demo-reservas";

  var storage = (function () {
    try { localStorage.setItem("cpp-test", "1"); localStorage.removeItem("cpp-test"); return localStorage; }
    catch (e) { return null; }
  })();

  function isRemote() { return Boolean(CFG.API_URL); }
  function isDemo() { return !isRemote() && Boolean(storage); }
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
    precios: function () { return call("precios"); },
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

  /* ---------- Prototipo (datos solo en este navegador) ---------- */
  function hoy() { return Core.iso(new Date()); }
  function espera() { return new Promise(function (r) { setTimeout(r, 250); }); }
  function leer(clave, porDefecto) {
    try { var v = JSON.parse(storage.getItem(clave)); return v == null ? porDefecto : v; } catch (e) { return porDefecto; }
  }
  function guardar(clave, valor) { storage.setItem(clave, JSON.stringify(valor)); }

  // Próximo día de la semana pedido (0 = domingo), desde mañana, más "semanas"
  function proximo(diaSemana, semanas) {
    var d = Core.parseIso(Core.primeraFecha(hoy()));
    while (d.getDay() !== diaSemana) d.setDate(d.getDate() + 1);
    d.setDate(d.getDate() + 7 * (semanas || 0));
    return Core.iso(d);
  }
  // Ese día de la semana, "semanas" atrás
  function anterior(diaSemana, semanas) {
    var d = Core.parseIso(hoy());
    d.setDate(d.getDate() - 1);
    while (d.getDay() !== diaSemana) d.setDate(d.getDate() - 1);
    d.setDate(d.getDate() - 7 * (semanas || 0));
    return Core.iso(d);
  }

  function sembrarDemo() {
    var cfg = Core.configPorDefecto();
    var porDia = [[12, 12], [0, 0], [0, 0], [6, 6], [6, 6], [10, 10], [12, 12]]; // domingo … sábado
    cfg.caballos = porDia.map(function (d) { return { m: d[0], t: d[1] }; });
    var medio = { Asado: { adulto: 42000, nino: 30000 }, Empanadas: { adulto: 36000, nino: 26000 } };
    cfg.precios = {
      "Mañana de campo": medio,
      "Tarde de campo": medio,
      "Día completo": { Asado: { adulto: 65000, nino: 45000 }, Empanadas: { adulto: 58000, nino: 40000 } }
    };
    cfg.senaPorcentaje = 30;
    cfg.instruccionesPago = "Ejemplo: transferí la seña al alias que te indicamos y respondé este mail con el comprobante.";
    cfg.emailAvisos = "reservas@ejemplo.com";
    cfg = Core.normalizarConfig(cfg);

    // Personas de ejemplo que vuelven, cada vez con gente distinta
    function per(nombre, dni, menu, nivel, extra) {
      return Object.assign({ nombre: nombre, dni: dni, nino: false, menu: menu || "Asado", nivel: nivel || "Monté alguna vez", vegetariano: false, celiaco: false }, extra || {});
    }
    var lucia = per("Lucía Fernández", "30111222", "Asado", "Tengo experiencia");
    var martin = per("Martín Gómez", "28999111", "Empanadas");
    var sofia = per("Sofía Ruiz", "35444555", "Empanadas", "Nunca monté", { vegetariano: true });
    var diego = per("Diego Sosa", "33222111");
    var carla = per("Carla Méndez", "36777888", "Empanadas", "Monté alguna vez", { celiaco: true });
    var juan = per("Juan Acosta", "31555666", "Asado", "Tengo experiencia");
    var tomas = per("Tomás Acosta", "52111222", "Empanadas", "Nunca monté", { nino: true });

    // Personas nuevas para completar los grupos
    var NOMBRES = ["Ana", "Bruno", "Camila", "Daniel", "Elena", "Franco", "Gabriela", "Hernán", "Inés", "Joaquín", "Julieta", "Lautaro", "Mariana", "Nicolás", "Olivia", "Pablo", "Romina", "Santiago", "Valeria", "Ezequiel", "Agustina", "Ramiro"];
    var APELLIDOS = ["López", "Martínez", "García", "Rodríguez", "Pérez", "Romero", "Díaz", "Torres", "Álvarez", "Benítez", "Castro", "Molina"];
    var n = 0;
    function nueva(nino) {
      n++;
      var nivel = Core.NIVELES[n % Core.NIVELES.length];
      return per(NOMBRES[n % NOMBRES.length] + " " + APELLIDOS[(n * 5) % APELLIDOS.length],
        String((nino ? 50000000 : 25000000) + n * 104729), n % 3 === 0 ? "Empanadas" : "Asado", nivel,
        { nino: Boolean(nino), vegetariano: n % 7 === 0 });
    }
    function grupo(fijas, adultosNuevos, ninosNuevos) {
      var adultos = fijas.filter(function (p) { return !p.nino; });
      var ninos = fijas.filter(function (p) { return p.nino; });
      for (var i = 0; i < adultosNuevos; i++) adultos.push(nueva(false));
      for (var j = 0; j < (ninosNuevos || 0); j++) ninos.push(nueva(true));
      return adultos.concat(ninos);
    }

    var ahora = new Date().toISOString();
    function r(id, estado, fecha, plan, personas, extra) {
      var ninos = personas.filter(function (p) { return p.nino; }).length;
      var adultos = personas.length - ninos;
      var imp = Core.calcularImporte(cfg, plan, personas);
      return Object.assign({
        id: id, creada: ahora, estado: estado, fecha: fecha, plan: plan, adultos: adultos, ninos: ninos,
        caballos: Core.caballosNecesarios(cfg, adultos, ninos), total: imp.total, sena: imp.sena,
        nombre: personas[0].nombre, email: "ejemplo@correo.com", telefono: "1100000000",
        personas: personas, comentarios: "", resuelta: estado === "pendiente" ? "" : ahora, motivo: ""
      }, extra || {});
    }

    var sab = proximo(6), dom = proximo(0), sab2 = proximo(6, 1);
    var reservas = [
      // Salidas que ya pasaron: arman el historial de cada persona
      r("DEMO-H1", "aceptada", anterior(6, 8), "Día completo", [lucia, martin, sofia]),
      r("DEMO-H2", "aceptada", anterior(0, 5), "Mañana de campo", [diego, lucia, carla]),
      r("DEMO-H3", "aceptada", anterior(6, 2), "Tarde de campo", [juan, martin, tomas]),
      // Próximas
      r("DEMO1", "aceptada", sab, "Día completo", grupo([], 6, 2)),
      r("DEMO2", "aceptada", sab, "Mañana de campo", grupo([sofia], 3)),
      r("DEMO3", "pendiente", sab, "Tarde de campo", grupo([lucia, martin], 1), { comentarios: "Festejamos un cumpleaños." }),
      r("DEMO4", "pendiente", sab, "Mañana de campo", grupo([carla], 1)),
      r("DEMO5", "pendiente", dom, "Día completo", grupo([juan, tomas], 4)),
      r("DEMO6", "aceptada", sab2, "Tarde de campo", grupo([diego], 9))
    ];
    guardar(K_CONFIG, cfg);
    guardar(K_RESERVAS, reservas);
    storage.setItem(K_VERSION, DEMO_VERSION);
    storage.removeItem("cpp-demo"); // marca de una versión anterior del prototipo
  }

  function demoConfig() { return Core.normalizarConfig(leer(K_CONFIG, null)); }
  function demoReservas() { return leer(K_RESERVAS, []); }

  function aviso(para, que) {
    return "Prototipo: no se mandó ningún mail. En el sistema real le llegaría a " + (para || "quien administra") + " " + que + ".";
  }

  var demo = {
    precios: async function () {
      await espera();
      return Object.assign({ ok: true }, Core.preciosPublicos(demoConfig()));
    },
    disponibilidad: async function (p) {
      await espera();
      return Object.assign({ ok: true }, Core.disponibilidad(demoConfig(), demoReservas(), p, hoy()));
    },
    solicitar: async function (datos) {
      await espera();
      if (datos && datos.sitio) return { ok: true, id: "", total: 0, sena: 0, email: "" }; // trampa para robots
      var cfg = demoConfig(), reservas = demoReservas();
      var r = Core.crearSolicitud(cfg, reservas, datos, hoy(), new Date().toISOString());
      reservas.push(r);
      guardar(K_RESERVAS, reservas);
      return { ok: true, id: r.id, total: r.total, sena: r.sena, email: r.email, demoAviso: aviso(r.email, "el mail con la seña, y a quien administra el aviso de la nueva solicitud") };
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
      guardar(K_RESERVAS, reservas);
      return { ok: true, reserva: r, demoAviso: aviso(r.email, "la confirmación de la reserva") };
    },
    rechazar: async function (token, id, motivo) {
      await espera();
      var reservas = demoReservas();
      var r = Core.rechazar(reservas, id, motivo, new Date().toISOString());
      guardar(K_RESERVAS, reservas);
      return { ok: true, reserva: r, demoAviso: aviso(r.email, "el aviso de que no se pudo confirmar") };
    },
    leerConfig: async function () { await espera(); return { ok: true, config: demoConfig() }; },
    guardarConfig: async function (token, config) {
      await espera();
      var cfg = Core.normalizarConfig(config);
      guardar(K_CONFIG, cfg);
      return { ok: true, config: cfg };
    },
    ocupacion: async function (token, desde, hasta) {
      await espera();
      return { ok: true, dias: Core.ocupacion(demoConfig(), demoReservas(), desde, hasta) };
    }
  };

  function backend() { return isRemote() ? remote : demo; }

  // Franja que avisa que es un prototipo (en la página y en el panel)
  function mountDemoBar(opciones) {
    var o = opciones || {};
    var bar = document.createElement("div");
    bar.className = "demo-bar";
    bar.setAttribute("role", "status");
    bar.innerHTML = '<span><strong>Prototipo:</strong> las reservas son de prueba y quedan solo en este navegador.</span>' +
      '<span class="demo-bar__actions">' +
      (o.enPanel ? '<a href="./#itinerarios">Probar una reserva</a>' : '<a href="admin.html">Ver el panel</a>') +
      '<button type="button">Reiniciar datos de ejemplo</button></span>';
    bar.querySelector("button").addEventListener("click", function () {
      sembrarDemo();
      window.location.reload();
    });
    document.body.appendChild(bar);
    document.body.classList.add("has-demo-bar");
  }

  // Cada visitante arranca con los datos de ejemplo (y se rehacen si cambió su forma)
  if (isDemo() && storage.getItem(K_VERSION) !== DEMO_VERSION) sembrarDemo();

  var api = {
    isRemote: isRemote, isDemo: isDemo, isEnabled: isEnabled,
    mountDemoBar: mountDemoBar,
    whatsapp: CFG.WHATSAPP || ""
  };
  ["precios", "disponibilidad", "solicitar", "login", "listar", "aceptar", "rechazar", "leerConfig", "guardarConfig", "ocupacion"].forEach(function (m) {
    api[m] = function () {
      if (!isEnabled()) return Promise.reject(Object.assign(new Error("Este navegador no permite guardar datos, así que no se puede probar el prototipo. Escribinos por WhatsApp."), { code: "off" }));
      var b = backend();
      return b[m].apply(b, arguments);
    };
  });
  return api;
})();
