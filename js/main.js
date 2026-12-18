// Cabalgatas por el parque · interacciones de la portada
// (la reserva está en reservar.html, con js/reserva.js)
(() => {
  const Core = window.ReservasCore;
  const Api = window.CPPApi;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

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

  /* ---------- Precio por persona en cada itinerario ---------- */
  function renderPlanPrices(cfg) {
    $$("[data-precio-plan]").forEach((box) => {
      const plan = box.dataset.precioPlan;
      const filas = Core.MENUS.map((m) => ({
        menu: m,
        adulto: Core.precioPersona(cfg, plan, m, false),
        nino: Core.precioPersona(cfg, plan, m, true)
      }));
      if (filas.some((f) => !f.adulto)) { box.hidden = true; return; }
      const ninos = filas.map((f) => f.nino).filter(Boolean);
      const notas = [];
      if (ninos.length) notas.push(`Niños desde ${Core.formatearPesos(Math.min(...ninos))}`);
      if (Api.isDemo()) notas.push("valores de ejemplo");
      box.innerHTML = `
        <span class="plan__price-title">Precio por persona</span>
        <dl>${filas.map((f) => `<div><dt>Con ${f.menu.toLowerCase()}</dt><dd>${Core.formatearPesos(f.adulto)}</dd></div>`).join("")}</dl>
        ${notas.length ? `<small>${notas.join(" · ")}</small>` : ""}`;
      box.hidden = false;
    });
  }

  Api.precios()
    .then((res) => renderPlanPrices({ precios: res.precios, senaPorcentaje: res.senaPorcentaje }))
    .catch(() => {}); // sin precios, los itinerarios se muestran sin el recuadro
})();
