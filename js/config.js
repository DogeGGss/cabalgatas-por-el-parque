// Configuración del sitio.
// API_URL: dirección de la aplicación web de Google Apps Script (termina en /exec).
//   Con una dirección cargada, las reservas se registran de verdad.
// DEMO_POR_DEFECTO: mientras API_URL esté vacía, todos los visitantes ven el
//   sistema de reservas en modo demo (prototipo): las reservas quedan solo en su
//   navegador y no le llegan a nadie. En false, el formulario vuelve a WhatsApp.
window.CPP_CONFIG = {
  API_URL: "",
  DEMO_POR_DEFECTO: true,
  WHATSAPP: "5491168628703"
};
