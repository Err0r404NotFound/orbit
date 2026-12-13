# Contribuir a Orbit

¡Gracias por tu interés! Algunas pautas para que todo sea fácil de revisar.

## Entorno

No hay compilación ni dependencias. Para desarrollar:

1. Haz un fork y clona tu copia.
2. Carga la carpeta en `chrome://extensions` → **Cargar descomprimida**.
3. Tras cada cambio, pulsa recargar en la tarjeta de la extensión y vuelve a abrir el dashboard.

Comprobación de sintaxis (la misma que ejecuta la CI):

```bash
for f in background.js js/*.js; do node --check "$f"; done
```

## Normas

- JavaScript moderno sin librerías externas: todo debe funcionar con la CSP de Manifest V3 (nada de CDN ni `eval`).
- Mantén las pausas aleatorias y los límites de frecuencia. **No se aceptarán PR que aumenten la velocidad
  de escaneo o desactiven las protecciones**, porque ponen en riesgo las cuentas de los usuarios.
- No añadas telemetría ni envíos de datos a servidores externos.
- Ningún dato personal real en issues, capturas ni tests: usa cuentas ficticias.
- Commits pequeños y descriptivos (se recomienda [Conventional Commits](https://www.conventionalcommits.org/es/)).
- Actualiza `CHANGELOG.md` en la sección correspondiente.

## Reportar errores

Abre un issue con la plantilla de bug e incluye los logs del panel de diagnóstico (botón de terminal),
**eliminando nombres de usuario e IDs**.
