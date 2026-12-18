// Cabalgatas por el parque · panel de administración
(() => {
  const Core = window.ReservasCore;
  const Api = window.CPPApi;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TOKEN_KEY = "cpp-admin-token";
  const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]; // lunes primero
  const hoy = () => Core.iso(new Date());

  const state = {
    token: null,
    reservas: [],
    filtro: "pendiente",
    config: null,
    occMonth: (() => { const d = new Date(); d.setDate(1); return d; })(),
    occDias: {},
    occSelected: null,
    fichas: new Map(),        // registro de personas por DNI (sale de las reservas aceptadas)
    regAbierta: null,         // DNI desplegado en la pestaña Personas
    // Solicitud recién hecha desde la página (admin.html?solicitud=ID): se muestra marcada
    highlight: new URLSearchParams(window.location.search).get("solicitud"),
    highlightPending: true
  };

  /* ---------- Vistas y avisos ---------- */
  const views = { login: $("#viewLogin"), panel: $("#viewPanel") };
  function show(name) {
    Object.entries(views).forEach(([k, el]) => { el.hidden = k !== name; });
    $("#logout").hidden = name !== "panel" || Api.isDemo();
  }

  let toastTimer = null;
  function toast(msg, tipo) {
    const el = $("#toast");
    el.textContent = msg;
    el.className = "toast" + (tipo ? ` toast--${tipo}` : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
  }

  // Si la sesión venció, vuelve a pedir la contraseña
  function authError(e) {
    if (e.code !== "auth") return false;
    sessionStorage.removeItem(TOKEN_KEY);
    state.token = null;
    show("login");
    const box = $("#loginError");
    box.textContent = e.message;
    box.hidden = false;
    return true;
  }

  /* ---------- Inicio ---------- */
  function init() {
    if (Api.isDemo()) {
      Api.mountDemoBar({ enPanel: true });
      state.token = "demo";
      openPanel();
      return;
    }
    state.token = sessionStorage.getItem(TOKEN_KEY);
    if (state.token) { openPanel(); return; }
    show("login");
    $("#password").focus();
  }

  function openPanel() {
    show("panel");
    loadReservas();
  }

  $("#loginForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("#loginBtn");
    const box = $("#loginError");
    const pw = $("#password").value;
    box.hidden = true;
    if (!pw) { box.textContent = "Escribí la contraseña."; box.hidden = false; return; }
    btn.disabled = true;
    btn.textContent = "Entrando…";
    try {
      const res = await Api.login(pw);
      state.token = res.token;
      sessionStorage.setItem(TOKEN_KEY, res.token);
      $("#password").value = "";
      openPanel();
    } catch (e) {
      box.textContent = e.message;
      box.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Entrar";
    }
  });

  $("#logout").addEventListener("click", () => {
    sessionStorage.removeItem(TOKEN_KEY);
    state.token = null;
    show("login");
  });

  /* ---------- Pestañas ---------- */
  function openTab(name) {
    $$(".tab").forEach((t) => {
      const active = t.dataset.tab === name;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", String(active));
    });
    $$(".tab-panel").forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
    if (name === "solicitudes") loadReservas();
    if (name === "calendario") loadOcupacion();
    if (name === "personas") loadRegistro();
    if (name === "config") loadConfig();
  }
  $$(".tab").forEach((tab) => tab.addEventListener("click", () => openTab(tab.dataset.tab)));

  /* ---------- Solicitudes ---------- */
  const ESTADO_TXT = { pendiente: "Pendiente", aceptada: "Aceptada", rechazada: "Rechazada" };
  const VACIO_TXT = {
    pendiente: "No hay solicitudes pendientes.",
    aceptada: "Todavía no hay reservas aceptadas.",
    rechazada: "No hay solicitudes rechazadas.",
    todas: "Todavía no llegó ninguna solicitud."
  };

  // Guarda las reservas y rearma el registro de personas a partir de ellas
  function setReservas(lista) {
    state.reservas = (lista || []).map((r) => ({ ...r, personas: Array.isArray(r.personas) ? r.personas : [] }));
    state.fichas = new Map(Core.registro(state.reservas, hoy()).map((f) => [f.dni, f]));
  }

  async function loadReservas() {
    const list = $("#reqList");
    if (!state.reservas.length) list.innerHTML = `<p class="empty">Cargando solicitudes…</p>`;
    try {
      const res = await Api.listar(state.token);
      setReservas(res.reservas);
      const nueva = state.highlightPending && state.reservas.find((r) => r.id === state.highlight);
      if (nueva) {
        state.filtro = nueva.estado;
        $$(".filter").forEach((b) => b.classList.toggle("is-active", b.dataset.filter === nueva.estado));
      }
      renderReservas();
      if (nueva) {
        state.highlightPending = false;
        const card = $(`.req[data-id="${CSS.escape(nueva.id)}"]`);
        if (card) card.scrollIntoView({ block: "center", behavior: "smooth" });
        window.history.replaceState(null, "", window.location.pathname);
      }
    } catch (e) {
      if (!authError(e)) list.innerHTML = `<p class="empty empty--error">${esc(e.message)}</p>`;
    }
  }

  $$(".filter").forEach((btn) => btn.addEventListener("click", () => {
    state.filtro = btn.dataset.filter;
    $$(".filter").forEach((b) => b.classList.toggle("is-active", b === btn));
    renderReservas();
  }));
  $("#reload").addEventListener("click", loadReservas);

  const telLink = (digitos) => {
    const d = String(digitos || "");
    const wa = d.startsWith("54") ? d : d.length === 10 ? `549${d}` : d;
    return `<a href="tel:+${esc(wa)}">${esc(d)}</a> · <a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>`;
  };
  const fechaHora = (isoTxt) => {
    const d = new Date(isoTxt);
    if (isNaN(d)) return "";
    return `${Core.formatearFecha(Core.iso(d))}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} h`;
  };

  function renderReservas() {
    const pendientes = state.reservas.filter((r) => r.estado === "pendiente");
    const badge = $("#badgePendientes");
    badge.textContent = pendientes.length;
    badge.hidden = pendientes.length === 0;

    const lista = state.reservas
      .filter((r) => state.filtro === "todas" || r.estado === state.filtro)
      .sort((a, b) => {
        if (state.filtro === "pendiente") return a.fecha.localeCompare(b.fecha) || String(a.creada).localeCompare(String(b.creada));
        return b.fecha.localeCompare(a.fecha);
      });

    const list = $("#reqList");
    if (!lista.length) { list.innerHTML = `<p class="empty">${VACIO_TXT[state.filtro]}</p>`; return; }
    list.innerHTML = lista.map(cardHtml).join("");
  }

  // DNI con puntos si es un número (30111222 → 30.111.222)
  const fmtDni = (dni) => (/^\d{7,8}$/.test(dni) ? dni.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : dni);
  const vecesTxt = (n) => (n === 1 ? "1 vez" : `${n} veces`);

  // Lo que se sabe de una persona sin contar esta misma reserva
  const antecedentesDe = (p, r) => Core.antecedentes(state.fichas.get(Core.normalizarDni(p.dni)), r.id);

  function visitasHtml(a) {
    const partes = [];
    if (a.fue === 0) partes.push(`<span class="visits visits--new">Primera vez</span>`);
    else partes.push(`<span class="visits visits--back">Vino ${vecesTxt(a.fue)}</span><small>Última: ${esc(Core.formatearFechaCorta(a.ultima))}</small>`);
    if (a.proximas > 0) partes.push(`<small>Otra reserva el ${esc(Core.formatearFechaCorta(a.proxima))}</small>`);
    return partes.join("");
  }

  function personasHtml(r) {
    if (!r.personas.length) return "";
    const filas = r.personas.map((p, i) => {
      const a = antecedentesDe(p, r);
      return `<tr>
        <td data-label="Nombre"><button type="button" class="link-btn" data-ver-dni="${esc(p.dni)}" title="Ver en el registro de personas">${esc(p.nombre)}</button>${i === 0 ? ` <small class="tag">Contacto</small>` : ""}${p.nino ? ` <small class="tag tag--nino">Niño</small>` : ""}</td>
        <td data-label="DNI">${esc(fmtDni(p.dni))}</td>
        <td data-label="Menú">${esc(p.menu)}</td>
        <td data-label="Experiencia">${esc(p.nivel)}</td>
        <td data-label="Alimentación">${esc(Core.describirDieta(p)) || "—"}</td>
        <td data-label="Visitas" class="people-table__visits">${visitasHtml(a)}</td>
      </tr>`;
    }).join("");
    return `
      <div class="req-people">
        <h4>Personas <span>Nombre y DNI para el seguro</span></h4>
        <table class="people-table">
          <thead><tr><th>Nombre</th><th>DNI</th><th>Menú</th><th>Experiencia</th><th>Alimentación</th><th>Visitas</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }

  // "2 de 3 ya vinieron"
  function vuelvenHtml(r) {
    if (!r.personas.length) return "";
    const vinieron = r.personas.filter((p) => antecedentesDe(p, r).fue > 0).length;
    if (!vinieron) return `<span class="badge badge--primera">Todos vienen por primera vez</span>`;
    return `<span class="badge badge--vuelven">${vinieron} de ${r.personas.length} ya vinieron</span>`;
  }

  function cardHtml(r) {
    const pasada = r.fecha < hoy();
    const filas = [
      ["Contacto", esc(r.nombre)],
      ["Email", `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>`],
      ["Teléfono", telLink(r.telefono)],
      ["Personas", `${esc(Core.describirPersonas(Number(r.adultos), Number(r.ninos)))} · ${esc(r.caballos)} caballos`],
      ["Almuerzo", esc(Core.describirMenus(r.personas)) || "—"],
      ["Total", Number(r.total) > 0 ? Core.formatearPesos(r.total) : "A definir"],
      ["Seña", Number(r.sena) > 0 ? Core.formatearPesos(r.sena) : "A definir"]
    ];
    if (r.comentarios) filas.push(["Comentarios", esc(r.comentarios)]);
    filas.push(["Recibida", esc(fechaHora(r.creada))]);
    if (r.estado !== "pendiente" && r.resuelta) filas.push([r.estado === "aceptada" ? "Aceptada" : "Rechazada", esc(fechaHora(r.resuelta))]);
    if (r.motivo) filas.push(["Motivo", esc(r.motivo)]);

    let avisos = "";
    let acciones = "";
    if (r.estado === "pendiente") {
      if (pasada) avisos = `<p class="req__warn">La fecha de esta solicitud ya pasó.</p>`;
      else if (r.entra === false) avisos = `<p class="req__warn">Ya no hay lugar para este grupo en esa fecha: otra reserva aceptada ocupó los caballos.</p>`;
      const puedeAceptar = !pasada && r.entra !== false;
      acciones = `
        <div class="req__actions">
          <button type="button" class="btn btn--saddle btn--sm" data-accept="${esc(r.id)}" ${puedeAceptar ? "" : "disabled"}>Aceptar</button>
          <button type="button" class="btn btn--ghost btn--sm" data-reject-open="${esc(r.id)}">Rechazar</button>
        </div>
        <div class="req__reject" data-reject-box="${esc(r.id)}" hidden>
          <label for="motivo-${esc(r.id)}">Motivo <span class="optional">(opcional, va en el mail al cliente)</span></label>
          <textarea id="motivo-${esc(r.id)}" rows="2" maxlength="500" placeholder="Ej: Ese día no tenemos lugar para un grupo tan grande."></textarea>
          <div class="req__actions">
            <button type="button" class="btn btn--sm req__danger" data-reject="${esc(r.id)}">Confirmar rechazo</button>
            <button type="button" class="btn btn--ghost btn--sm" data-reject-cancel="${esc(r.id)}">Cancelar</button>
          </div>
        </div>`;
    }

    // En el prototipo, distingue las solicitudes hechas desde la página de las de ejemplo
    const desdeLaPagina = Api.isDemo() && !String(r.id).startsWith("DEMO");
    const marcada = r.id === state.highlight;

    return `
      <article class="req req--${esc(r.estado)}${marcada ? " is-highlight" : ""}" data-id="${esc(r.id)}">
        <header class="req__head">
          <div>
            <span class="req__date">${esc(Core.formatearFecha(r.fecha))}</span>
            <h3>${esc(r.plan)} · ${esc(Core.describirPersonas(Number(r.adultos), Number(r.ninos)))}</h3>
          </div>
          <div class="req__badges">
            ${marcada ? `<span class="badge badge--nueva">Tu solicitud</span>` : desdeLaPagina ? `<span class="badge badge--nueva">Hecha desde la página</span>` : ""}
            ${vuelvenHtml(r)}
            <span class="badge badge--${esc(r.estado)}">${ESTADO_TXT[r.estado] || esc(r.estado)}</span>
          </div>
        </header>
        <dl class="req__grid">${filas.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
        ${personasHtml(r)}
        ${avisos}${acciones}
      </article>`;
  }

  $("#reqList").addEventListener("click", async (ev) => {
    const t = ev.target;
    const verDni = t.closest("[data-ver-dni]");
    if (verDni) { verEnRegistro(verDni.dataset.verDni); return; }
    const accept = t.closest("[data-accept]");
    const open = t.closest("[data-reject-open]");
    const cancel = t.closest("[data-reject-cancel]");
    const reject = t.closest("[data-reject]");

    if (open || cancel) {
      const id = (open || cancel).dataset.rejectOpen || (open || cancel).dataset.rejectCancel;
      const box = $(`[data-reject-box="${CSS.escape(id)}"]`);
      box.hidden = Boolean(cancel);
      if (open) box.querySelector("textarea").focus();
      return;
    }

    if (accept) {
      const r = state.reservas.find((x) => x.id === accept.dataset.accept);
      if (!r) return;
      const turnos = Core.PLANES[r.plan].turnos.map((x) => Core.TURNOS[x].toLowerCase()).join(" y ");
      if (!window.confirm(`¿Aceptar la reserva de ${r.nombre}?\n\nSe ocupan ${r.caballos} caballos el ${Core.formatearFecha(r.fecha).toLowerCase()} (turno ${turnos}) y le llega la confirmación por mail.`)) return;
      accept.disabled = true;
      accept.textContent = "Aceptando…";
      try {
        const res = await Api.aceptar(state.token, r.id);
        toast(res.demoAviso || `Reserva aceptada. Le avisamos a ${r.nombre} por mail.`, "ok");
      } catch (e) {
        if (authError(e)) return;
        toast(e.message, "error");
      }
      state.occDias = {};
      loadReservas();
      return;
    }

    if (reject) {
      const id = reject.dataset.reject;
      const r = state.reservas.find((x) => x.id === id);
      const motivo = $(`#motivo-${CSS.escape(id)}`).value;
      reject.disabled = true;
      reject.textContent = "Rechazando…";
      try {
        const res = await Api.rechazar(state.token, id, motivo);
        toast(res.demoAviso || `Solicitud rechazada. Le avisamos a ${r ? r.nombre : "la persona"} por mail.`, "ok");
      } catch (e) {
        if (authError(e)) return;
        toast(e.message, "error");
      }
      loadReservas();
    }
  });

  /* ---------- Calendario de ocupación ---------- */
  const WEEK = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

  async function loadOcupacion() {
    const y = state.occMonth.getFullYear(), m = state.occMonth.getMonth();
    $("#occTitle").textContent = `${Core.MESES[m].charAt(0).toUpperCase()}${Core.MESES[m].slice(1)} ${y}`;
    $("#occGrid").classList.add("is-loading");
    try {
      const [occ] = await Promise.all([
        Api.ocupacion(state.token, Core.iso(new Date(y, m, 1)), Core.iso(new Date(y, m + 1, 0))),
        state.reservas.length ? null : Api.listar(state.token).then((r) => setReservas(r.reservas))
      ]);
      state.occDias = occ.dias || {};
      renderOcc();
    } catch (e) {
      if (!authError(e)) $("#occGrid").innerHTML = `<p class="empty empty--error">${esc(e.message)}</p>`;
    } finally {
      $("#occGrid").classList.remove("is-loading");
    }
  }

  function turnoHtml(nombre, cap, ocup) {
    if (cap === 0) return `<span class="occ__t is-closed"><span class="occ__l">${nombre} </span>—</span>`;
    const libres = Math.max(0, cap - ocup);
    const cls = libres === 0 ? "is-full" : libres <= Math.max(2, Math.floor(cap / 4)) ? "is-low" : "is-ok";
    // Se muestra cuántos están ocupados (gente anotada) sobre el total de caballos del turno
    return `<span class="occ__t ${cls}" title="${ocup} ocupados de ${cap}${libres ? ` · ${libres} libres` : " · completo"}"><span class="occ__l">${nombre} </span><b>${ocup}</b><small>/${cap}</small></span>`;
  }

  function renderOcc() {
    const y = state.occMonth.getFullYear(), m = state.occMonth.getMonth();
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    const dias = new Date(y, m + 1, 0).getDate();
    const pendientesPorDia = {};
    state.reservas.forEach((r) => { if (r.estado === "pendiente") pendientesPorDia[r.fecha] = (pendientesPorDia[r.fecha] || 0) + 1; });

    let html = WEEK.map((d) => `<span class="occ__dow">${d}</span>`).join("");
    for (let i = 0; i < offset; i++) html += `<span></span>`;
    for (let d = 1; d <= dias; d++) {
      const f = Core.iso(new Date(y, m, d));
      const info = state.occDias[f];
      if (!info) { html += `<span class="occ__day is-past"><span class="occ__num">${d}</span></span>`; continue; }
      const pend = pendientesPorDia[f] || 0;
      const cls = ["occ__day", f < hoy() ? "is-past" : "", info.excepcion ? "is-ex" : "", f === state.occSelected ? "is-selected" : ""].filter(Boolean).join(" ");
      html += `<button type="button" class="${cls}" data-fecha="${f}">
        <span class="occ__num">${d}${pend ? `<i class="occ__pend" title="${pend} pendiente(s)">${pend}</i>` : ""}</span>
        ${turnoHtml("M", info.cap.m, info.occ.m)}
        ${turnoHtml("T", info.cap.t, info.occ.t)}
      </button>`;
    }
    $("#occGrid").innerHTML = html;
    if (state.occSelected && state.occDias[state.occSelected]) renderOccDay(state.occSelected);
  }

  // Cantidades con singular y plural: cuantos(2, "vegetariano", "vegetarianos")
  const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const NIVEL_TXT = {
    "Nunca monté": ["nunca montó", "nunca montaron"],
    "Monté alguna vez": ["montó alguna vez", "montaron alguna vez"],
    "Tengo experiencia": ["con experiencia", "con experiencia"]
  };

  // Detalle de un día: turnos, un resumen para la cocina y los guías, y quiénes cabalgan
  function renderOccDay(f) {
    const info = state.occDias[f];
    const box = $("#occDay");
    const delDia = state.reservas.filter((r) => r.fecha === f && r.estado !== "rechazada");
    const aceptadas = delDia.filter((r) => r.estado === "aceptada");
    const pendientes = delDia.filter((r) => r.estado === "pendiente");
    const fila = (nombre, cap, ocup) => `<li><strong>${nombre}</strong> ${cap === 0 ? "cerrado" : `${ocup} de ${cap} caballos ocupados · ${ocup >= cap ? "completo" : cuantos(cap - ocup, "libre", "libres")}`}</li>`;

    // Una fila por jinete o amazona de las reservas aceptadas, agrupadas por reserva
    const jinetes = aceptadas.flatMap((r) => (r.personas.length
      ? r.personas.map((p, i) => ({ p, r, contacto: i === 0, grupo: i === 0 }))
      : [{ p: { nombre: r.nombre, dni: "", menu: "", nivel: "" }, r, contacto: true, grupo: true, sinDatos: true }]));
    const conDatos = jinetes.filter((j) => !j.sinDatos).map((j) => j.p);
    const ninos = conDatos.filter((p) => p.nino).length;
    const veg = conDatos.filter((p) => p.vegetariano).length;
    const cel = conDatos.filter((p) => p.celiaco).length;
    const niveles = Core.NIVELES
      .map((n) => [n, conDatos.filter((p) => p.nivel === n).length])
      .filter(([, c]) => c > 0)
      .map(([n, c]) => `${c} ${NIVEL_TXT[n] ? NIVEL_TXT[n][c === 1 ? 0 : 1] : n.toLowerCase()}`);
    const resumen = jinetes.length ? `
      <dl class="occ-day__resumen">
        <div><dt>Cabalgan</dt><dd>${cuantos(jinetes.length, "persona", "personas")}${ninos ? ` (${cuantos(ninos, "niño", "niños")})` : ""}</dd></div>
        <div><dt>Almuerzo</dt><dd>${esc(Core.describirMenus(conDatos)) || "—"}</dd></div>
        <div><dt>Alimentación</dt><dd>${[veg ? cuantos(veg, "vegetariano", "vegetarianos") : "", cel ? cuantos(cel, "celíaco", "celíacos") : ""].filter(Boolean).join(" · ") || "Sin pedidos especiales"}</dd></div>
        <div><dt>Experiencia</dt><dd>${esc(niveles.join(" · ")) || "—"}</dd></div>
      </dl>` : "";

    const filas = jinetes.map(({ p, r, contacto, grupo, sinDatos }) => {
      const dieta = Core.describirDieta(p);
      const fue = sinDatos ? null : antecedentesDe(p, r).fue;
      const nombre = p.dni
        ? `<button type="button" class="link-btn" data-ver-dni="${esc(p.dni)}" title="Ver en el registro de personas">${esc(p.nombre)}</button>`
        : esc(p.nombre);
      return `<tr${grupo ? ` class="is-grupo"` : ""}>
        <td data-label="Jinete">${nombre}${contacto ? ` <small class="tag">Contacto</small>` : ""}${p.nino ? ` <small class="tag tag--nino">Niño</small>` : ""}</td>
        <td data-label="Plan">${esc(r.plan)}</td>
        <td data-label="Menú">${esc(p.menu) || "—"}${dieta ? `<small class="people-table__nota">${esc(dieta)}</small>` : ""}</td>
        <td data-label="Experiencia"${p.nivel === Core.NIVELES[0] ? ` class="nivel--nuevo"` : ""}>${esc(p.nivel) || "—"}</td>
        <td data-label="Visitas">${fue === null ? "—" : fue === 0 ? `<span class="visits visits--new">Primera vez</span>` : `<span class="visits visits--back">Vino ${vecesTxt(fue)}</span>`}</td>
      </tr>`;
    }).join("");

    const tabla = jinetes.length ? `
      <h3 class="occ-day__sub">Jinetes y amazonas <span>${jinetes.length}</span></h3>
      <table class="people-table occ-day__table">
        <thead><tr><th>Jinete</th><th>Plan</th><th>Menú</th><th>Experiencia</th><th>Visitas</th></tr></thead>
        <tbody>${filas}</tbody>
      </table>` : "";

    const pend = pendientes.length ? `
      <h3 class="occ-day__sub">Solicitudes pendientes <small>todavía no ocupan caballos</small></h3>
      <ul class="occ-day__list">${pendientes.map((r) => `
        <li><span class="badge badge--pendiente">${ESTADO_TXT.pendiente}</span>
        <span>${esc(r.plan)} · ${esc(Core.describirPersonas(Number(r.adultos), Number(r.ninos)))} · ${esc(r.nombre)}</span></li>`).join("")}</ul>` : "";

    box.innerHTML = `
      <h2>${esc(Core.formatearFecha(f))}${info.excepcion ? ` <span class="badge badge--ex">Excepción</span>` : ""}</h2>
      <ul class="occ-day__turnos">${fila("Mañana:", info.cap.m, info.occ.m)}${fila("Tarde:", info.cap.t, info.occ.t)}</ul>
      ${resumen}${tabla}
      ${delDia.length ? "" : `<p class="empty">No hay reservas para este día.</p>`}
      ${!aceptadas.length && pendientes.length ? `<p class="empty">Todavía no hay reservas aceptadas para este día.</p>` : ""}
      ${pend}`;
    box.hidden = false;
  }

  // Desde el detalle del día, el nombre lleva al registro de esa persona
  $("#occDay").addEventListener("click", (ev) => {
    const verDni = ev.target.closest("[data-ver-dni]");
    if (verDni) verEnRegistro(verDni.dataset.verDni);
  });

  $$("[data-occ-nav]").forEach((b) => b.addEventListener("click", () => {
    state.occMonth.setMonth(state.occMonth.getMonth() + Number(b.dataset.occNav));
    state.occSelected = null;
    $("#occDay").hidden = true;
    loadOcupacion();
  }));

  $("#occGrid").addEventListener("click", (ev) => {
    const day = ev.target.closest("button.occ__day");
    if (!day) return;
    state.occSelected = day.dataset.fecha;
    $$(".occ__day.is-selected").forEach((d) => d.classList.remove("is-selected"));
    day.classList.add("is-selected");
    renderOccDay(state.occSelected);
  });

  /* ---------- Registro de personas ---------- */
  const sinAcentos = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const listaNombres = (nombres) => (nombres.length <= 1 ? nombres.join("") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`);

  async function loadRegistro() {
    if (!state.reservas.length) $("#regList").innerHTML = `<p class="empty">Cargando…</p>`;
    try {
      const res = await Api.listar(state.token);
      setReservas(res.reservas);
      renderReservas();
      renderRegistro();
    } catch (e) {
      if (!authError(e)) $("#regList").innerHTML = `<p class="empty empty--error">${esc(e.message)}</p>`;
    }
  }

  // Orden de la tabla: se cambia tocando el encabezado de la columna
  const regOrden = { col: "fue", dir: -1 };
  const REG_ORDEN = {
    nombre: (f) => sinAcentos(f.nombre),
    fue: (f) => f.fue,
    ultima: (f) => f.ultima,
    proxima: (f) => f.proxima
  };
  function ordenarFichas(lista) {
    const valor = REG_ORDEN[regOrden.col];
    return [...lista].sort((a, b) => {
      const va = valor(a), vb = valor(b);
      // Las fechas vacías van siempre al final
      if ((va === "") !== (vb === "")) return va === "" ? 1 : -1;
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return cmp * regOrden.dir || sinAcentos(a.nombre).localeCompare(sinAcentos(b.nombre));
    });
  }

  function renderRegistro() {
    const todas = [...state.fichas.values()];
    const q = sinAcentos($("#regBuscar").value.trim());
    const qDni = Core.normalizarDni(q);
    const lista = ordenarFichas(q ? todas.filter((f) => sinAcentos(f.nombre).includes(q) || (qDni.length >= 3 && f.dni.includes(qDni))) : todas);
    const vuelven = todas.filter((f) => f.fue > 1).length;
    $("#regCount").textContent = q
      ? `${lista.length} de ${todas.length} personas`
      : `${todas.length} personas · ${vuelven} vinieron más de una vez`;

    if (!lista.length) {
      $("#regList").innerHTML = `<p class="empty">${q ? (qDni.length >= 6 ? "No hay nadie con ese DNI en reservas aceptadas: si está en una solicitud, es su primera vez." : "No encontramos a nadie con esa búsqueda.") : "Todavía no hay reservas aceptadas."}</p>`;
      return;
    }

    const th = (col, txt) => {
      if (!col) return `<th scope="col">${txt}</th>`;
      const activa = regOrden.col === col;
      const flecha = activa ? (regOrden.dir > 0 ? "▲" : "▼") : "↕";
      return `<th scope="col" aria-sort="${activa ? (regOrden.dir > 0 ? "ascending" : "descending") : "none"}">
        <button type="button" class="reg-sort${activa ? " is-active" : ""}" data-orden="${col}">${txt}<span aria-hidden="true">${flecha}</span></button></th>`;
    };

    const filas = lista.map((f) => {
      const abierta = state.regAbierta === f.dni || lista.length === 1;
      const dieta = Core.describirDieta(f);
      const salidas = f.visitas.length;
      const visitas = [...f.visitas].reverse().map((v) => `
        <li class="${v.pasada ? "" : "is-next"}">
          <span class="reg__date">${esc(Core.formatearFechaCorta(v.fecha))}${v.pasada ? "" : ` <span class="badge badge--aceptada">Próxima</span>`}</span>
          <span class="reg__plan">${esc(v.plan)}</span>
          <span>${v.companeros.length ? `${v.pasada ? "Fue" : "Va"} con ${esc(listaNombres(v.companeros))}` : `${v.pasada ? "Fue" : "Va"} sin acompañantes`}</span>
        </li>`).join("");
      return `
        <tr class="reg-row${abierta ? " is-open" : ""}" data-dni="${esc(f.dni)}">
          <td data-label="Nombre"><strong>${esc(f.nombre)}</strong>${f.nino ? ` <small class="tag tag--nino">Niño</small>` : ""}</td>
          <td data-label="DNI" class="reg-num">${esc(fmtDni(f.dni))}</td>
          <td data-label="Veces que vino"><span class="reg-veces${f.fue > 1 ? " is-back" : f.fue === 0 ? " is-zero" : ""}">${f.fue}</span></td>
          <td data-label="Última vez" class="reg-num">${f.ultima ? esc(Core.formatearFechaCorta(f.ultima)) : "—"}</td>
          <td data-label="Próxima" class="reg-num">${f.proxima ? `<span class="reg-proxima">${esc(Core.formatearFechaCorta(f.proxima))}</span>` : "—"}</td>
          <td data-label="Experiencia"${f.nivel === Core.NIVELES[0] ? ` class="nivel--nuevo"` : ""}>${esc(f.nivel) || "—"}</td>
          <td data-label="Alimentación">${esc(dieta) || "—"}</td>
          <td class="reg-row__toggle"><button type="button" class="link-btn" aria-expanded="${abierta}">${abierta ? "Ocultar" : `Ver ${salidas === 1 ? "salida" : `${salidas} salidas`}`}</button></td>
        </tr>
        ${abierta ? `<tr class="reg-detail"><td colspan="8">
          <span class="reg-detail__title">Salidas de ${esc(f.nombre)}</span>
          <ol class="reg__visits">${visitas}</ol>
        </td></tr>` : ""}`;
    }).join("");

    $("#regList").innerHTML = `
      <div class="reg-wrap">
        <table class="reg-table">
          <thead><tr>
            ${th("nombre", "Nombre")}${th("", "DNI")}${th("fue", "Veces")}${th("ultima", "Última vez")}${th("proxima", "Próxima")}${th("", "Experiencia")}${th("", "Alimentación")}<th scope="col"><span class="sr-only">Salidas</span></th>
          </tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }

  $("#regBuscar").addEventListener("input", renderRegistro);
  $("#regList").addEventListener("click", (ev) => {
    const orden = ev.target.closest("[data-orden]");
    if (orden) {
      const col = orden.dataset.orden;
      // Primer toque: nombre de la A a la Z, próxima salida de la más cercana; veces y última vez, de mayor a menor
      regOrden.dir = regOrden.col === col ? -regOrden.dir : col === "nombre" || col === "proxima" ? 1 : -1;
      regOrden.col = col;
      renderRegistro();
      return;
    }
    const row = ev.target.closest(".reg-row");
    if (!row) return;
    const dni = row.dataset.dni;
    state.regAbierta = state.regAbierta === dni ? null : dni;
    renderRegistro();
  });

  // Desde una solicitud: abre el registro buscando a esa persona
  function verEnRegistro(dni) {
    $("#regBuscar").value = Core.normalizarDni(dni);
    state.regAbierta = Core.normalizarDni(dni);
    openTab("personas");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Configuración: caballos, excepciones y precios ---------- */
  async function loadConfig() {
    $("#configStatus").textContent = "Cargando…";
    try {
      const res = await Api.leerConfig(state.token);
      state.config = res.config;
      renderConfig();
      $("#configStatus").textContent = "";
    } catch (e) {
      if (!authError(e)) $("#configStatus").textContent = e.message;
    }
  }

  const numInput = (attrs, value, label) =>
    `<input type="number" min="0" inputmode="numeric" ${attrs} value="${Number(value) || 0}" aria-label="${esc(label)}" />`;

  function renderConfig() {
    const c = state.config;
    $("#cfgCaballos").innerHTML = ORDEN_DIAS.map((i) => {
      const dia = Core.DIAS[i].charAt(0).toUpperCase() + Core.DIAS[i].slice(1);
      return `<tr><th scope="row">${dia}</th>
        <td>${numInput(`data-dia="${i}" data-turno="m"`, c.caballos[i].m, `${dia}, mañana`)}</td>
        <td>${numInput(`data-dia="${i}" data-turno="t"`, c.caballos[i].t, `${dia}, tarde`)}</td></tr>`;
    }).join("");
    $("#cfgPrecios").innerHTML = Object.keys(Core.PLANES).map((p) => `<tr><th scope="row">${esc(p)}</th>
      ${Core.MENUS.map((m) => ["adulto", "nino"].map((tipo) =>
        `<td>${numInput(`data-plan="${esc(p)}" data-menu="${m}" data-tipo="${tipo}" step="500"`, c.precios[p][m][tipo], `${p}, menú de ${m.toLowerCase()}, ${tipo === "nino" ? "niño" : "adulto"}`)}</td>`).join("")).join("")}
      </tr>`).join("");
    $("#cfgSenaPct").value = c.senaPorcentaje;
    $("#cfgNinos").checked = c.ninosOcupanCaballo;
    $("#cfgEmail").value = c.emailAvisos;
    $("#cfgPago").value = c.instruccionesPago;
    $("#exFecha").min = Core.primeraFecha(hoy());
    renderExcepciones();
  }

  function renderExcepciones() {
    const ex = state.config.excepciones;
    const fechas = Object.keys(ex).filter((f) => f >= hoy()).sort();
    $("#exList").innerHTML = fechas.length
      ? fechas.map((f) => `<li>
          <span><strong>${esc(Core.formatearFecha(f))}</strong> · ${ex[f].m === 0 && ex[f].t === 0 ? "Cerrado" : `Mañana ${ex[f].m} · Tarde ${ex[f].t}`}</span>
          <button type="button" class="btn btn--ghost btn--sm" data-ex-del="${f}">Quitar</button></li>`).join("")
      : `<li class="empty">No hay excepciones cargadas.</li>`;
  }

  const markDirty = () => { $("#configStatus").textContent = "Hay cambios sin guardar."; };
  $("#configForm").addEventListener("input", (ev) => { if (!ev.target.closest(".ex-add")) markDirty(); });

  $("#exAdd").addEventListener("click", () => {
    const f = $("#exFecha").value;
    if (!Core.esIso(f) || f < hoy()) { toast("Elegí una fecha desde hoy en adelante para la excepción.", "error"); return; }
    state.config.excepciones[f] = { m: Math.max(0, Number($("#exM").value) || 0), t: Math.max(0, Number($("#exT").value) || 0) };
    $("#exFecha").value = "";
    renderExcepciones();
    markDirty();
  });

  $("#exList").addEventListener("click", (ev) => {
    const del = ev.target.closest("[data-ex-del]");
    if (!del) return;
    delete state.config.excepciones[del.dataset.exDel];
    renderExcepciones();
    markDirty();
  });

  function readConfigForm() {
    const c = JSON.parse(JSON.stringify(state.config));
    $$("#cfgCaballos input").forEach((inp) => { c.caballos[Number(inp.dataset.dia)][inp.dataset.turno] = Number(inp.value) || 0; });
    $$("#cfgPrecios input").forEach((inp) => { c.precios[inp.dataset.plan][inp.dataset.menu][inp.dataset.tipo] = Number(inp.value) || 0; });
    c.senaPorcentaje = Math.min(100, Math.max(0, Number($("#cfgSenaPct").value) || 0));
    c.ninosOcupanCaballo = $("#cfgNinos").checked;
    c.emailAvisos = $("#cfgEmail").value.trim();
    c.instruccionesPago = $("#cfgPago").value.trim();
    // Las excepciones de fechas pasadas ya no sirven
    Object.keys(c.excepciones).forEach((f) => { if (f < hoy()) delete c.excepciones[f]; });
    return c;
  }

  $("#configForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const email = $("#cfgEmail").value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { toast("Revisá el email de avisos.", "error"); $("#cfgEmail").focus(); return; }
    const btn = $("#saveConfig");
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      const res = await Api.guardarConfig(state.token, readConfigForm());
      state.config = res.config;
      renderConfig();
      state.occDias = {};
      $("#configStatus").textContent = "Cambios guardados.";
      toast("Listo: la página ya muestra la disponibilidad y los precios con estos valores.", "ok");
    } catch (e) {
      if (!authError(e)) toast(e.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Guardar cambios";
    }
  });

  init();
})();
