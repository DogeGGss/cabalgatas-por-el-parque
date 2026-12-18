// Cabalgatas por el parque · interacciones de la landing
(() => {
  const CFG = window.CPP_CONFIG || {};
  // Número de WhatsApp para reservas y consultas, en formato internacional (sin +, espacios ni guiones)
  const WHATSAPP = CFG.WHATSAPP || "5491168628703";
  const Core = window.ReservasCore;
  const Api = window.CPPApi;

  // Con el sistema de reservas conectado (o en modo demo) se reserva online;
  // si no, el formulario arma el mensaje y abre WhatsApp como antes.
  const online = Boolean(Core && Api && Api.isEnabled());
  document.body.classList.toggle("reservas-online", online);
  if (Api && Api.isDemo()) Api.mountDemoBar();

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Nav: fondo al hacer scroll y menú en celular ---------- */
  const nav = $("#nav");
  const toggle = $("#navToggle");
  const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 20);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const setMenu = (open) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
    document.body.style.overflow = open ? "hidden" : "";
  };
  toggle.addEventListener("click", () => setMenu(!nav.classList.contains("is-open")));
  $$("#navLinks a").forEach((a) => a.addEventListener("click", () => setMenu(false)));

  /* ---------- Hero: en pantallas angostas mostramos el lado de los jinetes ---------- */
  const scene = $(".hero__scene");
  const narrow = window.matchMedia("(max-width: 600px)");
  const alignScene = () => scene.setAttribute("preserveAspectRatio", narrow.matches ? "xMaxYMax slice" : "xMidYMax slice");
  alignScene();
  narrow.addEventListener("change", alignScene);

  /* ---------- Aparición al hacer scroll ---------- */
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("is-visible");
        io.unobserve(e.target);
      }
    }),
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
  );
  $$(".reveal").forEach((el) => io.observe(el));

  /* ---------- Botón flotante: se oculta en la sección de reservas ---------- */
  const floatBtn = $(".wa-float");
  const booking = $("#reservar");
  if (online) {
    // Con reservas online, WhatsApp queda para consultas
    floatBtn.href = `https://wa.me/${WHATSAPP}`;
    floatBtn.target = "_blank";
    floatBtn.rel = "noopener";
    floatBtn.setAttribute("aria-label", "Consultas por WhatsApp");
  }
  new IntersectionObserver(
    ([e]) => floatBtn.classList.toggle("is-hidden", e.isIntersecting),
    { threshold: 0.15 }
  ).observe(booking);

  /* ---------- Formulario de reserva (común a los dos modos) ---------- */
  const form = $("#bookingForm");
  const counts = { adultos: 2, ninos: 0 };
  const limits = { adultos: [1, 60], ninos: [0, 40] };
  const getPlan = () => $('input[name="itinerario"]:checked', form).value;
  let onFormChange = () => {};

  $$(".stepper").forEach((st) => {
    const name = st.dataset.name;
    const out = $("output", st);
    st.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-step]");
      if (!btn) return;
      const [min, max] = limits[name];
      counts[name] = Math.min(max, Math.max(min, counts[name] + Number(btn.dataset.step)));
      out.textContent = counts[name];
      onFormChange("personas");
    });
  });

  form.addEventListener("input", (ev) => {
    ev.target.closest(".field")?.classList.remove("has-error");
    onFormChange(ev.target.name);
  });
  form.addEventListener("change", (ev) => onFormChange(ev.target.name));

  // Los botones "Reservar este plan" dejan elegido ese itinerario en el formulario
  $$("[data-plan]").forEach((btn) => btn.addEventListener("click", () => {
    const radio = $$('input[name="itinerario"]', form).find((r) => r.value === btn.dataset.plan);
    if (radio && !radio.checked) { radio.checked = true; onFormChange("itinerario"); }
  }));

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const describePeople = () => {
    let txt = plural(counts.adultos, "adulto", "adultos");
    if (counts.ninos > 0) txt += ` + ${plural(counts.ninos, "niño", "niños")}`;
    return txt;
  };

  if (online) setupOnline();
  else setupWhatsapp();

  /* ---------- Modo WhatsApp: arma el mensaje y abre WhatsApp ---------- */
  function setupWhatsapp() {
    const preview = $("#preview");
    const fecha = $("#fecha");

    // La fecha mínima es mañana
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    fecha.min = iso(tomorrow);

    const formatDate = (value) => {
      if (!value) return "";
      const d = new Date(`${value}T12:00:00`);
      const txt = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      return txt.charAt(0).toUpperCase() + txt.slice(1);
    };

    const buildMessage = () => {
      const data = new FormData(form);
      const nombre = (data.get("nombre") || "").trim();
      const comentarios = (data.get("comentarios") || "").trim();
      const dieta = data.getAll("dieta");
      const lines = [
        `¡Hola! 👋 Quiero reservar en Cabalgatas por el parque 🐴`,
        ``,
        `*Nombre:* ${nombre || "…"}`,
        `*Fecha:* ${formatDate(data.get("fecha")) || "…"}`,
        `*Personas:* ${describePeople()}`,
        `*Itinerario:* ${data.get("itinerario")}`,
        `*Menú del almuerzo:* ${data.get("menu")}`,
        `*Experiencia a caballo:* ${data.get("nivel")}`,
      ];
      if (dieta.length) lines.push(`*Alimentación:* hay ${dieta.join(" y ")}`);
      if (comentarios) lines.push(`*Comentarios:* ${comentarios}`);
      lines.push(``, `¿Hay lugar para esa fecha? ¡Gracias!`);
      return lines.join("\n");
    };

    // Vista previa con el formato de WhatsApp (*negrita*)
    const render = () => {
      preview.innerHTML = escapeHtml(buildMessage()).replace(/\*(.+?)\*/g, "<strong>$1</strong>");
    };

    const validate = () => {
      const nombre = $("#nombre");
      const fechaOk = Boolean(fecha.value) && fecha.value >= fecha.min;
      const nombreOk = nombre.value.trim().length >= 2;
      fecha.closest(".field").classList.toggle("has-error", !fechaOk);
      nombre.closest(".field").classList.toggle("has-error", !nombreOk);
      if (!fechaOk) { fecha.focus(); return false; }
      if (!nombreOk) { nombre.focus(); return false; }
      return true;
    };

    onFormChange = render;
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!validate()) return;
      const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(buildMessage())}`;
      window.open(url, "_blank", "noopener");
    });
    render();
  }

  /* ---------- Modo online: calendario con lugar y solicitud de reserva ---------- */
  function setupOnline() {
    const calRoot = $("#calendar");
    const calField = $("#calField");
    const alertBox = $("#formAlert");
    const submitBtn = $("#submitOnline");
    const done = $("#bookingDone");
    $("#summaryWa").href = `https://wa.me/${WHATSAPP}`;

    const hoy = Core.iso(new Date());
    const primera = Core.primeraFecha(hoy);
    const ultima = Core.ultimaFecha(hoy);
    const monthKey = (s) => s.slice(0, 7);
    const WEEK = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

    const state = {
      view: Core.parseIso(primera),   // mes que se muestra
      selected: null,                 // fecha elegida (AAAA-MM-DD)
      available: new Set(),
      loading: false,
      error: "",
      sena: null
    };
    state.view.setDate(1);
    const cache = new Map();
    let requestId = 0;

    const showAlert = (msg) => { alertBox.textContent = msg; alertBox.hidden = !msg; };

    const queryKey = () => `${getPlan()}|${counts.adultos}|${counts.ninos}|${Core.iso(state.view).slice(0, 7)}`;

    let pendingKey = null;
    let debounce = null;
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
        const res = await Api.disponibilidad({ plan: getPlan(), adultos: counts.adultos, ninos: counts.ninos, desde, hasta });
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
      state.sena = res.sena;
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

    function renderSummary() {
      $("#sumPlan").textContent = getPlan();
      $("#sumFecha").textContent = state.selected ? Core.formatearFecha(state.selected) : "Elegí una fecha";
      $("#sumPersonas").textContent = describePeople();
      $("#sumMenu").textContent = `Menú de ${form.menu.value.toLowerCase()}`;
      $("#sumSena").textContent = state.sena == null ? "…" : state.sena > 0 ? Core.formatearPesos(state.sena) : "A confirmar";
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

    onFormChange = (name) => {
      if (name === "itinerario" || name === "personas") {
        state.sena = null;
        loadSoon();
      }
      renderSummary();
    };

    const validate = () => {
      const checks = [
        [calField, Boolean(state.selected), null],
        [$("#nombre").closest(".field"), $("#nombre").value.trim().length >= 2, $("#nombre")],
        [$("#email").closest(".field"), /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test($("#email").value.trim()), $("#email")],
        [$("#telefono").closest(".field"), (() => { const n = $("#telefono").value.replace(/\D/g, "").length; return n >= 8 && n <= 15; })(), $("#telefono")]
      ];
      let first = null;
      checks.forEach(([field, ok, input]) => {
        field.classList.toggle("has-error", !ok);
        if (!ok && !first) first = input || field;
      });
      if (first) {
        if (first === calField) calField.scrollIntoView({ block: "center", behavior: "smooth" });
        else first.focus();
        return false;
      }
      return true;
    };

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      showAlert("");
      if (!validate()) return;
      const data = new FormData(form);
      const datos = {
        plan: getPlan(),
        adultos: counts.adultos,
        ninos: counts.ninos,
        fecha: state.selected,
        nombre: data.get("nombre").trim(),
        email: data.get("email").trim(),
        telefono: data.get("telefono").trim(),
        menu: data.get("menu"),
        nivel: data.get("nivel"),
        dieta: data.getAll("dieta"),
        comentarios: (data.get("comentarios") || "").trim(),
        sitio: data.get("sitio") || ""
      };
      submitBtn.disabled = true;
      submitBtn.textContent = "Enviando…";
      try {
        const res = await Api.solicitar(datos);
        showDone(res, datos);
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

    function showDone(res, datos) {
      const sena = Number(res.sena) || 0;
      const detalle = `${escapeHtml(datos.plan)} · ${escapeHtml(Core.formatearFecha(datos.fecha))} · ${escapeHtml(describePeople())}`;
      $("#doneText").innerHTML = `<strong>${detalle}</strong><br />` + (sena > 0
        ? `Te mandamos un mail a <strong>${escapeHtml(datos.email)}</strong> con la seña de <strong>${Core.formatearPesos(sena)}</strong> y cómo pagarla. La reserva queda confirmada cuando la recibimos.`
        : `Te mandamos un mail a <strong>${escapeHtml(datos.email)}</strong> con el detalle. Te vamos a indicar el monto de la seña y cómo pagarla; la reserva queda confirmada cuando la recibimos.`);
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
      done.scrollIntoView({ block: "center", behavior: "smooth" });
    }

    $("#doneAgain").addEventListener("click", () => {
      ["nombre", "email", "telefono", "comentarios"].forEach((n) => { form[n].value = ""; });
      $$('input[name="dieta"]', form).forEach((c) => { c.checked = false; });
      state.selected = null;
      cache.clear();
      done.hidden = true;
      form.hidden = false;
      loadAvailability();
      renderSummary();
    });

    renderCalendar();
    renderSummary();
    loadAvailability();
  }

  /* ---------- Año del footer ---------- */
  $("#year").textContent = new Date().getFullYear();
})();
