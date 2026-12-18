// Cabalgatas por el parque · página de reserva (reservar.html?plan=…)
(() => {
  const Core = window.ReservasCore;
  const Api = window.CPPApi;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const escapeHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Se llega desde "Reservar este plan": sin un plan válido, vuelve a los itinerarios
  const plan = new URLSearchParams(window.location.search).get("plan");
  if (!Core.PLANES[plan]) { window.location.replace("./#itinerarios"); return; }

  const form = $("#bookingForm");
  const done = $("#bookingDone");
  const calRoot = $("#calendar");
  const calField = $("#calField");
  const personsRoot = $("#persons");
  const alertBox = $("#formAlert");
  const submitBtn = $("#submitOnline");

  $("#chosenPlan").textContent = plan;
  $("#chosenDetalle").textContent = Core.PLANES[plan].detalle;
  document.title = `Reservá ${plan} · Cabalgatas por el parque`;

  const hoy = Core.iso(new Date());
  const primera = Core.primeraFecha(hoy);
  const ultima = Core.ultimaFecha(hoy);
  const monthKey = (s) => s.slice(0, 7);
  const WEEK = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

  const state = {
    counts: { adultos: 2, ninos: 0 },
    view: Core.parseIso(primera),   // mes que se muestra
    selected: null,                 // fecha elegida (AAAA-MM-DD)
    available: new Set(),
    loading: false,
    error: ""
  };
  state.view.setDate(1);

  const precios = { cfg: null };
  const precioDe = (menu, nino) => (precios.cfg ? Core.precioPersona(precios.cfg, plan, menu, nino) : 0);

  // Datos de cada persona. Adultos y niños por separado, así cambiar la cantidad
  // de uno no corre los datos ya cargados del otro. El contacto va con el adulto 1.
  const blank = () => ({ nombre: "", dni: "", menu: Core.MENUS[0], nivel: Core.NIVELES[0], vegetariano: false, celiaco: false });
  const datos = { adultos: [], ninos: [] };
  const contacto = { email: "", telefono: "" };
  const personas = () => {
    const lista = [];
    for (let i = 0; i < state.counts.adultos; i++) lista.push({ ...(datos.adultos[i] ||= blank()), nino: false });
    for (let i = 0; i < state.counts.ninos; i++) lista.push({ ...(datos.ninos[i] ||= blank()), nino: true });
    return lista;
  };
  const datoDe = (i) => (i < state.counts.adultos ? datos.adultos[i] : datos.ninos[i - state.counts.adultos]);

  const describePeople = () => Core.describirPersonas(state.counts.adultos, state.counts.ninos);
  const showAlert = (msg) => { alertBox.textContent = msg; alertBox.hidden = !msg; };

  /* ---------- Cantidad de personas ---------- */
  $$(".stepper").forEach((st) => {
    const name = st.dataset.name;
    const out = $("output", st);
    st.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-step]");
      if (!btn) return;
      const [min, max] = Core.LIMITES[name];
      const antes = state.counts[name];
      state.counts[name] = Math.min(max, Math.max(min, antes + Number(btn.dataset.step)));
      if (state.counts[name] === antes) return;
      out.textContent = state.counts[name];
      renderPersons();
      loadSoon();
      renderSummary();
    });
  });

  /* ---------- Una ficha por persona ---------- */
  const campo = (id, label, input, error) => `
    <div class="field">
      <label for="${id}">${label}</label>
      ${input}
      ${error ? `<small class="field__error"${error.attr || ""}>${error.txt}</small>` : ""}
    </div>`;

  function renderPersons() {
    personsRoot.innerHTML = personas().map((p, i) => {
      const id = `p${i}`;
      const titulo = p.nino ? `Niño ${i - state.counts.adultos + 1}` : `Adulto ${i + 1}`;
      const menuOpts = Core.MENUS.map((m) => {
        const precio = precioDe(m, p.nino);
        return `<option value="${m}" ${p.menu === m ? "selected" : ""}>${m}${precio ? ` · ${Core.formatearPesos(precio)}` : ""}</option>`;
      }).join("");
      const nivelOpts = Core.NIVELES.map((n) => `<option ${p.nivel === n ? "selected" : ""}>${n}</option>`).join("");
      const contactoHtml = i === 0
        ? campo("email", "Email", `<input id="email" data-c="email" type="email" autocomplete="email" value="${escapeHtml(contacto.email)}" placeholder="tu@email.com" />`,
            { txt: "Revisá tu email: ahí te mandamos la seña y la confirmación." }) +
          campo("telefono", "Teléfono", `<input id="telefono" data-c="telefono" type="tel" autocomplete="tel" value="${escapeHtml(contacto.telefono)}" placeholder="Ej: 11 2345-6789" />`,
            { txt: "Revisá tu teléfono." })
        : "";
      return `
        <div class="person${i === 0 ? " person--contacto" : ""}" data-index="${i}">
          <div class="person__head">
            <strong>${titulo}</strong>
            ${i === 0 ? `<span class="person__tag">Contacto de la reserva</span>` : ""}
          </div>
          <div class="person__grid">
            ${campo(`${id}-nombre`, "Nombre y apellido", `<input id="${id}-nombre" data-k="nombre" type="text" autocomplete="${i === 0 ? "name" : "off"}" value="${escapeHtml(p.nombre)}" placeholder="${i === 0 ? "Ej: Lucía Fernández" : "Nombre y apellido"}" />`, { txt: "Escribí nombre y apellido." })}
            ${campo(`${id}-dni`, "DNI", `<input id="${id}-dni" data-k="dni" type="text" inputmode="numeric" autocomplete="off" value="${escapeHtml(p.dni)}" placeholder="Ej: 30.123.456" />`, { txt: "Revisá el DNI.", attr: ' data-error="dni"' })}
            ${contactoHtml}
            ${campo(`${id}-menu`, "Menú del almuerzo", `<select id="${id}-menu" data-k="menu">${menuOpts}</select>`)}
            ${campo(`${id}-nivel`, "Experiencia a caballo", `<select id="${id}-nivel" data-k="nivel">${nivelOpts}</select>`)}
          </div>
          <div class="checks">
            <label class="check"><input type="checkbox" data-k="vegetariano" ${p.vegetariano ? "checked" : ""} /> Vegetariano</label>
            <label class="check"><input type="checkbox" data-k="celiaco" ${p.celiaco ? "checked" : ""} /> Celíaco (sin TACC)</label>
          </div>
        </div>`;
    }).join("");
  }

  const onPersonInput = (ev) => {
    const el = ev.target;
    const row = el.closest(".person");
    if (!row) return;
    el.closest(".field")?.classList.remove("has-error");
    if (el.dataset.c) { contacto[el.dataset.c] = el.value; return; }
    if (!el.dataset.k) return;
    const d = datoDe(Number(row.dataset.index));
    d[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value;
    if (el.dataset.k === "menu") renderSummary();
  };
  personsRoot.addEventListener("input", onPersonInput);
  personsRoot.addEventListener("change", onPersonInput);
  form.addEventListener("input", (ev) => ev.target.closest(".field")?.classList.remove("has-error"));

  /* ---------- Calendario con lugar ---------- */
  const cache = new Map();
  let requestId = 0;
  let pendingKey = null;
  let debounce = null;
  const queryKey = () => `${state.counts.adultos}|${state.counts.ninos}|${Core.iso(state.view).slice(0, 7)}`;

  const loadSoon = () => {
    clearTimeout(debounce);
    state.loading = true;
    renderCalendar();
    debounce = setTimeout(loadAvailability, 300);
  };

  async function loadAvailability() {
    const key = queryKey();
    if (key === pendingKey) return; // ya se está pidiendo lo mismo
    const y = state.view.getFullYear(), m = state.view.getMonth();
    const desde = Core.iso(new Date(y, m, 1));
    const hasta = Core.iso(new Date(y, m + 1, 0));
    const id = ++requestId;
    if (cache.has(key)) {
      pendingKey = null;
      applyAvailability(cache.get(key));
      return;
    }
    pendingKey = key;
    state.loading = true;
    state.error = "";
    renderCalendar();
    try {
      const res = await Api.disponibilidad({ plan, adultos: state.counts.adultos, ninos: state.counts.ninos, desde, hasta });
      cache.set(key, res);
      if (id === requestId) { pendingKey = null; applyAvailability(res); }
    } catch (e) {
      if (id !== requestId) return;
      pendingKey = null;
      state.loading = false;
      state.available = new Set();
      state.error = e.message || "No pudimos cargar la disponibilidad.";
      renderCalendar();
    }
  }

  function applyAvailability(res) {
    state.loading = false;
    state.error = "";
    state.available = new Set(res.fechas);
    if (state.selected && monthKey(state.selected) === Core.iso(state.view).slice(0, 7) && !state.available.has(state.selected)) {
      state.selected = null;
      showAlert("La fecha que habías elegido no tiene lugar para este plan y esta cantidad de personas. Elegí otra.");
    }
    renderCalendar();
    renderSummary();
  }

  function renderCalendar() {
    const y = state.view.getFullYear(), m = state.view.getMonth();
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const viewKey = Core.iso(state.view).slice(0, 7);
    const canPrev = viewKey > monthKey(primera);
    const canNext = viewKey < monthKey(ultima);
    const title = `${Core.MESES[m].charAt(0).toUpperCase()}${Core.MESES[m].slice(1)} ${y}`;

    let html = `<div class="cal__head">
      <button type="button" class="cal__nav" data-nav="-1" aria-label="Mes anterior" ${canPrev ? "" : "disabled"}>‹</button>
      <strong class="cal__title" aria-live="polite">${title}</strong>
      <button type="button" class="cal__nav" data-nav="1" aria-label="Mes siguiente" ${canNext ? "" : "disabled"}>›</button>
    </div>
    <div class="cal__grid${state.loading ? " is-loading" : ""}">`;
    html += WEEK.map((d) => `<span class="cal__dow">${d}</span>`).join("");
    for (let i = 0; i < offset; i++) html += `<span class="cal__pad"></span>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const f = Core.iso(new Date(y, m, d));
      const out = f < primera || f > ultima;
      const free = !out && !state.loading && state.available.has(f);
      const cls = ["cal__day", out ? "is-out" : free ? "is-free" : state.loading ? "" : "is-full", f === state.selected ? "is-selected" : ""].filter(Boolean).join(" ");
      const label = `${Core.formatearFecha(f)}: ${out ? "no disponible" : free ? "hay lugar" : "sin lugar"}`;
      html += `<button type="button" class="${cls}" data-fecha="${f}" aria-label="${label}" aria-pressed="${f === state.selected}" ${free ? "" : "disabled"}>${d}</button>`;
    }
    html += `</div>
    <div class="cal__foot">
      <span class="cal__key"><i class="is-free"></i>Hay lugar</span>
      <span class="cal__key"><i class="is-full"></i>Sin lugar</span>
      <span class="cal__status">${state.loading ? "Buscando lugar…" : escapeHtml(state.error)}</span>
    </div>`;
    calRoot.innerHTML = html;
  }

  calRoot.addEventListener("click", (ev) => {
    const navBtn = ev.target.closest("[data-nav]");
    if (navBtn) {
      state.view.setMonth(state.view.getMonth() + Number(navBtn.dataset.nav));
      loadAvailability();
      return;
    }
    const day = ev.target.closest(".cal__day.is-free");
    if (!day) return;
    state.selected = day.dataset.fecha;
    calField.classList.remove("has-error");
    showAlert("");
    renderCalendar();
    renderSummary();
  });

  /* ---------- Resumen con total y seña ---------- */
  function renderSummary() {
    $("#sumPlan").textContent = plan;
    $("#sumFecha").textContent = state.selected ? Core.formatearFecha(state.selected) : "Elegí una fecha";
    $("#sumPersonas").textContent = describePeople();
    $("#sumMenu").textContent = Core.describirMenus(personas()) || "—";
    const imp = precios.cfg ? Core.calcularImporte(precios.cfg, plan, personas()) : null;
    const conPrecio = imp && imp.total > 0;
    $("#sumTotal").textContent = !precios.cfg ? "…" : conPrecio ? Core.formatearPesos(imp.total) : "A confirmar";
    $("#sumSena").textContent = !precios.cfg ? "…" : conPrecio && imp.sena > 0 ? Core.formatearPesos(imp.sena) : "A confirmar";
    $("#sumPct").textContent = conPrecio && precios.cfg.senaPorcentaje ? ` (${precios.cfg.senaPorcentaje}% del total)` : "";
  }

  /* ---------- Validación y envío ---------- */
  const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
  const telOk = (v) => { const n = v.replace(/\D/g, "").length; return n >= 8 && n <= 15; };

  function validate() {
    const errores = [];
    const marcar = (field, ok, foco) => {
      field.classList.toggle("has-error", !ok);
      if (!ok) errores.push(foco || field);
    };

    marcar(calField, Boolean(state.selected));

    const vistos = new Map();
    $$(".person", personsRoot).forEach((row, i) => {
      const d = datoDe(Number(row.dataset.index));
      const nombre = $('[data-k="nombre"]', row);
      const dni = $('[data-k="dni"]', row);
      const nom = d.nombre.replace(/\s+/g, " ").trim();
      marcar(nombre.closest(".field"), nom.length >= 3 && nom.includes(" "), nombre);
      const n = Core.normalizarDni(d.dni);
      const errDni = $('[data-error="dni"]', row);
      let ok = Core.dniValido(n);
      errDni.textContent = "Revisá el DNI.";
      if (ok && vistos.has(n)) { ok = false; errDni.textContent = "Este DNI ya está en otra persona del grupo."; }
      vistos.set(n, true);
      marcar(dni.closest(".field"), ok, dni);
      if (i === 0) {
        const email = $("#email"), tel = $("#telefono");
        marcar(email.closest(".field"), emailOk(contacto.email), email);
        marcar(tel.closest(".field"), telOk(contacto.telefono), tel);
      }
    });

    const first = errores[0];
    if (!first) return true;
    if (first === calField) calField.scrollIntoView({ block: "center", behavior: "smooth" });
    else first.focus();
    showAlert(errores.length > 1 ? `Revisá los ${errores.length} datos marcados en rojo.` : "Revisá el dato marcado en rojo.");
    return false;
  }

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    showAlert("");
    if (!validate()) return;
    const solicitud = {
      plan,
      adultos: state.counts.adultos,
      ninos: state.counts.ninos,
      fecha: state.selected,
      personas: personas().map(({ nombre, dni, menu, nivel, vegetariano, celiaco }) => ({ nombre: nombre.trim(), dni, menu, nivel, vegetariano, celiaco })),
      email: contacto.email.trim(),
      telefono: contacto.telefono.trim(),
      comentarios: $("#comentarios").value.trim(),
      sitio: $("#sitio").value
    };
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando…";
    try {
      const res = await Api.solicitar(solicitud);
      showDone(res, solicitud);
    } catch (e) {
      showAlert(e.message || "No pudimos enviar la solicitud. Probá de nuevo.");
      if (e.code === "sin_lugar") {
        cache.clear();
        state.selected = null;
        loadAvailability();
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Enviar solicitud de reserva";
    }
  });

  function showDone(res, solicitud) {
    const sena = Number(res.sena) || 0;
    const total = Number(res.total) || 0;
    const detalle = `${escapeHtml(solicitud.plan)} · ${escapeHtml(Core.formatearFecha(solicitud.fecha))} · ${escapeHtml(describePeople())}`;
    $("#doneText").innerHTML = `<strong>${detalle}</strong><br />` + (sena > 0
      ? `Te mandamos un mail a <strong>${escapeHtml(solicitud.email)}</strong> con la seña de <strong>${Core.formatearPesos(sena)}</strong> (total del grupo: ${Core.formatearPesos(total)}) y cómo pagarla. La reserva queda confirmada cuando la recibimos.`
      : `Te mandamos un mail a <strong>${escapeHtml(solicitud.email)}</strong> con el detalle. Te vamos a indicar el monto de la seña y cómo pagarla; la reserva queda confirmada cuando la recibimos.`);
    const demo = $("#doneDemo");
    demo.textContent = res.demoAviso || "";
    demo.hidden = !res.demoAviso;
    // En el prototipo, lleva al panel con la solicitud recién hecha marcada
    const toPanel = $("#donePanel");
    toPanel.hidden = !(Api.isDemo() && res.id);
    toPanel.href = `admin.html?solicitud=${encodeURIComponent(res.id || "")}`;
    form.hidden = true;
    done.hidden = false;
    done.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Inicio ---------- */
  renderPersons();
  renderCalendar();
  renderSummary();
  loadAvailability();

  Api.precios()
    .then((res) => {
      precios.cfg = { precios: res.precios, senaPorcentaje: res.senaPorcentaje };
      renderPersons();
      renderSummary();
    })
    .catch(() => {
      precios.cfg = Core.normalizarConfig({}); // sin precios: el total queda "a confirmar"
      renderSummary();
    });
})();
