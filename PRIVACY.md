# Privacidad

Orbit no recopila, transmite ni vende ningún dato.

- **Qué guarda:** snapshots de tus listas (ID, usuario, nombre, URL de la foto, privada/verificada),
  tu lista blanca y tus ajustes, en `chrome.storage.local` de tu navegador.
- **A dónde se conecta:** solo a `instagram.com` (con tu sesión) y a los CDN de imágenes de Instagram
  (`cdninstagram.com`, `fbcdn.net`) para mostrar fotos de perfil. No hay servidores propios ni analítica.
- **Permisos:**
  - `cookies`: leer el token CSRF y tu ID de usuario de Instagram.
  - `scripting` y `tabs`: ejecutar las peticiones dentro de una pestaña de instagram.com y abrir el dashboard.
  - `storage` y `unlimitedStorage`: guardar snapshots de cuentas grandes.
- **Borrar tus datos:** elimina snapshots desde el dashboard o desinstala la extensión.
