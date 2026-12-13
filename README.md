<div align="center">

<img src="icons/icon128.png" width="96" alt="Orbit">

# Orbit

**Analiza tus seguidores y seguidos de Instagram desde tu propio navegador.**
Sin servidores, sin contraseñas, sin cuentas de terceros.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-1b1a17?style=flat-square)
![Sin dependencias](https://img.shields.io/badge/dependencias-0-4f7a32?style=flat-square)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-c8401c?style=flat-square)

[Instalación](#instalación) · [Funciones](#funciones) · [Uso responsable](#uso-responsable) · [Privacidad](PRIVACY.md) · [English](#english)

</div>

---

<p align="center">
  <img src="docs/screenshots/dashboard-dark.png" width="900" alt="Dashboard de Orbit en modo oscuro">
</p>

<details>
<summary>Modo claro</summary>
<p align="center"><img src="docs/screenshots/dashboard-light.png" width="900" alt="Dashboard de Orbit en modo claro"></p>
</details>

<sub>Capturas generadas con datos ficticios.</sub>

## Por qué Orbit

La mayoría de apps de "quién no me sigue" te piden la contraseña o envían tus datos a sus servidores.
Orbit es una extensión que se ejecuta **solo en tu navegador**, usa la sesión de Instagram que ya tienes abierta
y guarda todo en el almacenamiento local de la extensión. No hay backend ni analítica: el código es todo lo que hay.

## Funciones

- **No me siguen de vuelta**, **mutuos** y **fans** (te siguen, no los sigues).
- **Dejaron de seguirte** entre escaneos, distinguiendo *unfollow* de *bloqueo o cuenta desactivada*, y detectando cambios de nombre de usuario.
- **Nuevos seguidores** desde el escaneo anterior.
- **Cuentas fantasma**: foto por defecto, sufijos numéricos, nombres aleatorios y palabras típicas de spam.
- **Verificadas**, filtros por cuentas públicas o privadas, búsqueda instantánea y varios órdenes.
- **Lista blanca**: marca famosos, marcas o amigos para que no cuenten en "No me siguen".
- **Historial**: snapshots con fecha, comparación entre dos escaneos cualesquiera y gráfico de evolución.
- **Exportación** de cualquier vista filtrada a CSV (compatible con Excel) o JSON.
- **Panel de diagnóstico** con cada petición, su código HTTP y su tiempo de respuesta.
- Modo oscuro y claro.

## Instalación

> Orbit no está en la Chrome Web Store. Se instala en modo desarrollador, en un minuto.

1. Descarga el último `orbit-vX.Y.Z.zip` desde [Releases](../../releases) y descomprímelo,
   o clona el repositorio:
   ```bash
   git clone https://github.com/Err0r404NotFound/orbit.git
   ```
2. Abre `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`).
3. Activa **Modo de desarrollador**.
4. Pulsa **Cargar descomprimida** y elige la carpeta del proyecto (la que contiene `manifest.json`).
5. Fija el icono de Orbit en la barra y haz clic en él: se abre el dashboard en una pestaña.
6. Inicia sesión en [instagram.com](https://www.instagram.com) en el mismo navegador y pulsa **Iniciar escaneo**.

**Actualizar:** reemplaza los archivos (o haz `git pull`) y pulsa recargar en la tarjeta de la extensión.
Tus snapshots y tu lista blanca se conservan.

## Uso responsable

Instagram **no publica** sus límites de uso, así que nadie puede dar una cifra exacta. Orbit aplica una pauta prudente
y te avisa antes de escanear si la superas (puedes continuar bajo tu responsabilidad):

| Tamaño de la cuenta (seguidores + seguidos) | Escaneos recomendados | Separación mínima |
|---|---|---|
| Hasta 5.000 | 2 cada 24 h | 6 h |
| Más de 5.000 | 1 cada 24 h | 24 h |

Además, durante el escaneo:

- Espera entre **1,5 y 3,5 s al azar** entre páginas y hace una **pausa larga de 8 a 16 s** cada 12 páginas.
- Ante un **HTTP 429**, un *checkpoint* o una sesión caída, **se pausa solo**, explica qué pasó y guarda el progreso.
  Si ves un 429, espera al menos 30 minutos antes de reanudar.
- El progreso se guarda tras cada página: puedes cerrar la pestaña y continuar más tarde.

## Cómo funciona

```
Icono ─► background.js (service worker) ─► pestaña de instagram.com
                                             └─ fetch a la API web con tus cookies,
                                                x-ig-app-id y token CSRF
dashboard.html ◄─ resultados ─┘
       └─ chrome.storage.local (snapshots, lista blanca, ajustes)
```

Las peticiones se ejecutan dentro de una pestaña de `instagram.com`, como si fuera la propia web.
Por eso no hace falta la contraseña y las cookies nunca salen de tu navegador.

### Estructura

```
├── manifest.json        Manifest V3
├── background.js        Service worker: abre el dashboard, ejecuta peticiones, proxy de imágenes
├── dashboard.html       Interfaz
├── styles.css           Estilos (tema claro y oscuro)
├── icons/               Iconos de la extensión
└── js/
    ├── dashboard.js     Render, filtros, lista blanca, exportación, avisos, diagnóstico
    ├── scanner.js       Motor de escaneo: pausas, reintentos, reanudación
    ├── ig-api.js        Endpoints y clasificación de errores
    ├── analysis.js      Cruce de listas y detección de cuentas fantasma
    ├── charts.js        Gráficos en canvas (sin librerías)
    ├── icons.js         Iconos SVG
    └── store.js         Persistencia
```

Sin dependencias, sin compilación y sin CDN: los gráficos y los iconos están escritos en el propio proyecto,
así que funciona con la política de seguridad de Manifest V3 tal cual.

## Preguntas frecuentes

**¿Es legal?** Analizar tu propia cuenta con tu propia sesión no es ilegal. Pero las
[Condiciones de uso de Instagram](https://help.instagram.com/581066165581870) prohíben la recopilación
automatizada sin permiso, así que Instagram **puede limitar o restringir temporalmente tu cuenta**.
Úsalo con moderación y bajo tu responsabilidad.

**¿Puede banearme?** El riesgo nunca es cero. Lo habitual ante un uso excesivo es un bloqueo temporal (HTTP 429)
o una verificación de seguridad. Respetar la pauta de arriba lo reduce mucho.

**¿Por qué algunos unfollows aparecen como "Sin verificar"?** La verificación consulta cada cuenta por su ID.
Instagram a veces limita ese endpoint en la web; en ese caso Orbit guarda el snapshot sin verificar
en lugar de arriesgar un bloqueo.

**¿Dónde están mis datos?** En `chrome.storage.local` de tu navegador. Si desinstalas la extensión, se borran.
Exporta a JSON si quieres una copia.

## Contribuir

Las contribuciones son bienvenidas: lee [CONTRIBUTING.md](CONTRIBUTING.md). Para problemas de seguridad, consulta [SECURITY.md](SECURITY.md).

## Aviso legal

Orbit es un proyecto independiente y **no está afiliado, respaldado ni patrocinado por Instagram ni por Meta Platforms, Inc.**
"Instagram" es una marca registrada de sus respectivos titulares y se menciona solo para describir la compatibilidad.
Usa endpoints internos no documentados que pueden cambiar en cualquier momento. Se distribuye "tal cual", sin garantías;
consulta la [licencia](LICENSE).

---

## English

**Orbit** is a privacy-first browser extension (Chrome Manifest V3) that analyzes your Instagram followers and following
locally: who doesn't follow you back, mutuals, fans, unfollowers between scans (unfollow vs. block or deactivated),
new followers, likely ghost or bot accounts, a whitelist, history charts and CSV/JSON export.

- No passwords, no servers, no dependencies, no build step.
- Built-in rate limiting (random 1.5–3.5 s delays, long pauses, automatic pause on HTTP 429) and a scan-frequency guard
  (2 scans/24 h for normal accounts, 1 for large ones).
- Install: `chrome://extensions` → Developer mode → **Load unpacked** → select this folder.

Not affiliated with Instagram or Meta. Automated access may violate Instagram's Terms of Use; use it sparingly and at your own risk.
UI language: Spanish.

## Licencia

[MIT](LICENSE)
