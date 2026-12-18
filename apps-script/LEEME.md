# Sistema de reservas · instalación del servidor

Las reservas se guardan en una planilla de Google, y un script de Google Apps Script hace de servidor: muestra qué fechas tienen lugar, registra las solicitudes, maneja el panel de administración y manda los mails.

Mientras no esté instalado, la página sigue mandando las reservas por WhatsApp como antes, y el panel (`admin.html`) solo se puede probar con datos de ejemplo.

Conviene instalarlo con la cuenta de Google de quien administra las reservas, porque los mails salen desde esa cuenta.

## Pasos

1. **Crear la planilla.** En Google Sheets, crear una planilla nueva, por ejemplo "Reservas Cabalgatas".
2. **Abrir Apps Script.** En la planilla: *Extensiones → Apps Script*.
3. **Pegar el código del servidor.** Borrar todo lo que hay en `Código.gs` y pegar el contenido de [`Codigo.gs`](Codigo.gs).
4. **Agregar la lógica compartida.** Tocar *+ → Secuencia de comandos*, llamar al archivo `core` y pegar el contenido de [`../js/reservas-core.js`](../js/reservas-core.js).
5. **Zona horaria.** En *Configuración del proyecto* (el engranaje), elegir la zona horaria *(GMT-03:00) Buenos Aires*.
6. **Contraseña del panel.** En la misma pantalla, en *Propiedades del script*, agregar una propiedad `ADMIN_PASSWORD` con la contraseña que se va a usar para entrar al panel.
7. **Preparar todo.** Volver al editor, elegir la función `configurar` arriba y tocar *Ejecutar*. Google pide permisos para la planilla y para mandar mails: aceptarlos.
8. **Publicar.** *Implementar → Nueva implementación*, tipo *Aplicación web*:
   - *Ejecutar como:* Yo
   - *Quién tiene acceso:* Cualquier usuario

   Tocar *Implementar* y copiar la URL que termina en `/exec`.
9. **Conectar la página.** Pegar esa URL en `js/config.js`, en `API_URL`, y subir el cambio a GitHub.
10. **Cargar los datos.** Entrar a `admin.html` con la contraseña y, en *Caballos y señas*, cargar los caballos de cada día, las señas por plan, el email que recibe los avisos y cómo se paga la seña.

## Cuando se cambie el código

Si cambia `Codigo.gs` o `js/reservas-core.js`, hay que pegar la versión nueva en Apps Script y después ir a *Implementar → Gestionar implementaciones → editar (lápiz) → Versión: nueva versión → Implementar*. La URL no cambia.

## Datos

- La hoja **Reservas** tiene una fila por solicitud, con su estado: `pendiente`, `aceptada` o `rechazada`. Conviene no editarla a mano.
- Los caballos, excepciones y señas se guardan en las propiedades del script y se editan desde el panel.
- Gmail permite unos 100 mails por día con una cuenta gratuita.
