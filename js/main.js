// Cabalgatas por el parque · interacciones de la landing
(() => {
  // Número de WhatsApp para reservas, en formato internacional (sin +, espacios ni guiones)
  const WHATSAPP = "5491168628703";

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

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
  new IntersectionObserver(
    ([e]) => floatBtn.classList.toggle("is-hidden", e.isIntersecting),
    { threshold: 0.15 }
  ).observe(booking);

  /* ---------- Formulario de reserva ---------- */
  const form = $("#bookingForm");
  const preview = $("#preview");
  const fecha = $("#fecha");
  const counts = { adultos: 2, ninos: 0 };
  const limits = { adultos: [1, 60], ninos: [0, 40] };

  // La fecha mínima es mañana
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  fecha.min = iso(tomorrow);

  $$(".stepper").forEach((st) => {
    const name = st.dataset.name;
    const out = $("output", st);
    st.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-step]");
      if (!btn) return;
      const [min, max] = limits[name];
      counts[name] = Math.min(max, Math.max(min, counts[name] + Number(btn.dataset.step)));
      out.textContent = counts[name];
      render();
    });
  });

  const formatDate = (value) => {
    if (!value) return "";
    const d = new Date(`${value}T12:00:00`);
    const txt = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  };

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  const buildMessage = () => {
    const data = new FormData(form);
    const nombre = (data.get("nombre") || "").trim();
    const comentarios = (data.get("comentarios") || "").trim();
    const dieta = data.getAll("dieta");

    let personas = plural(counts.adultos, "adulto", "adultos");
    if (counts.ninos > 0) personas += ` + ${plural(counts.ninos, "niño", "niños")}`;

    const lines = [
      `¡Hola! 👋 Quiero reservar en Cabalgatas por el parque 🐴`,
      ``,
      `*Nombre:* ${nombre || "…"}`,
      `*Fecha:* ${formatDate(data.get("fecha")) || "…"}`,
      `*Personas:* ${personas}`,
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
  const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const render = () => {
    preview.innerHTML = escapeHtml(buildMessage()).replace(/\*(.+?)\*/g, "<strong>$1</strong>");
  };

  const validate = () => {
    let ok = true;
    const nombreField = $("#nombre").closest(".field");
    const fechaField = fecha.closest(".field");
    const nombreOk = $("#nombre").value.trim().length >= 2;
    const fechaOk = Boolean(fecha.value) && fecha.value >= fecha.min;
    nombreField.classList.toggle("has-error", !nombreOk);
    fechaField.classList.toggle("has-error", !fechaOk);
    if (!nombreOk) { ok = false; $("#nombre").focus(); }
    else if (!fechaOk) { ok = false; fecha.focus(); }
    return ok;
  };

  form.addEventListener("input", (ev) => {
    ev.target.closest(".field")?.classList.remove("has-error");
    render();
  });
  form.addEventListener("change", render);

  // Los botones "Reservar este plan" dejan elegido ese itinerario en el formulario
  $$("[data-plan]").forEach((btn) => btn.addEventListener("click", () => {
    const radio = $$('input[name="itinerario"]', form).find((r) => r.value === btn.dataset.plan);
    if (radio) { radio.checked = true; render(); }
  }));

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(buildMessage())}`;
    window.open(url, "_blank", "noopener");
  });

  render();

  /* ---------- Año del footer ---------- */
  $("#year").textContent = new Date().getFullYear();
})();
