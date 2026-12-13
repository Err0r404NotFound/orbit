# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

## [1.1.0] - 2026-12-13

### Añadido
- Aviso de frecuencia de escaneo: 2 cada 24 h (6 h de separación) o 1 al día en cuentas de más de 5.000 relaciones.
- Indicador de escaneos usados y tiempo hasta el próximo recomendado.
- Detalle de la respuesta de Instagram en el panel de diagnóstico.

### Cambiado
- Nuevo diseño de la interfaz, más ligero y fluido (sin desenfoques ni animaciones continuas).
- El perfil propio se obtiene con endpoints web; el escaneo funciona aunque no se pueda leer el nombre de usuario.
- La verificación de unfollows se omite (sin pausar el escaneo) si Instagram la limita.

### Corregido
- Los botones Pausar y Cancelar aparecían sin escaneo activo.

## [1.0.0] - 2026-12-13

- Primera versión: escaneo con pausas aleatorias, snapshots, comparación histórica, lista blanca,
  detección de cuentas fantasma, gráficos y exportación CSV/JSON.
