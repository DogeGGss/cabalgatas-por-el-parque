// Cabalgatas por el parque · partes comunes de las páginas públicas:
// barra de navegación, botón de consultas, franja del prototipo y año del pie.
(() => {
  const CFG = window.CPP_CONFIG || {};
  const WHATSAPP = CFG.WHATSAPP || "5491168628703";
  const $ = (sel) => document.querySelector(sel);

  if (window.CPPApi && window.CPPApi.isDemo()) window.CPPApi.mountDemoBar();

  /* Barra: fondo al hacer scroll y menú en celular */
  const nav = $("#nav");
  const toggle = $("#navToggle");
  const fija = nav.classList.contains("is-scrolled"); // en la página de reserva siempre tiene fondo
  const onScroll = () => nav.classList.toggle("is-scrolled", fija || window.scrollY > 20);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const setMenu = (open) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
    document.body.style.overflow = open ? "hidden" : "";
  };
  toggle.addEventListener("click", () => setMenu(!nav.classList.contains("is-open")));
  document.querySelectorAll("#navLinks a").forEach((a) => a.addEventListener("click", () => setMenu(false)));

  /* Botón flotante y links de consultas por WhatsApp */
  document.querySelectorAll(".wa-float, #summaryWa").forEach((a) => { a.href = `https://wa.me/${WHATSAPP}`; });

  /* Año del pie */
  const year = $("#year");
  if (year) year.textContent = new Date().getFullYear();
})();
