# NEXO 1.0.215

## Acceso y cierre de sesión
- Cerrar sesión revoca la sesión remota cuando hay conexión, elimina el token local y retira la clave AES del dispositivo.
- Tras cerrar sesión, NEXO oculta toda la interfaz y presenta la pantalla de acceso.
- La pantalla de acceso no se puede descartar con el botón Cerrar, tocando el fondo ni pulsando Escape.
- Una instalación sin sesión y una sesión vencida o inválida requieren autenticación antes de mostrar NEXO.
- Si la sesión vence o la sincronización falla, el formulario de acceso vuelve a habilitarse para permitir reintentar.
- Al iniciar sesión correctamente y completar la sincronización, vuelve a mostrarse la interfaz.

## Conservación de datos
- La memoria, el historial, la enciclopedia y los datos locales no se eliminan al cerrar sesión.
- Los documentos sincronizados continúan cifrados en el dispositivo antes de enviarse al servidor.
