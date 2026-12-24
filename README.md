# GestionVPS

WebApp instalable (PWA) y API para administrar WireGuard, dentro del panel RED JSUS en Contabo. Instalación y migración en [docs/WEBAPP.md](docs/WEBAPP.md). El repositorio nunca contiene claves privadas ni contraseñas. La APK Android se retiró en diciembre de 2026; su código sigue en el historial de Git (hasta el commit `253fd3e`).

## Arquitectura

- `web/static/`: interfaz en HTML, CSS y JavaScript sin compilación, con consulta cada 5 s, lista de clientes, planes, perfiles `.conf` y QR local.
- `backend/api.py`: FastAPI sin privilegios, HTTPS en 8443, credenciales administrativas independientes, contraseñas scrypt, tokens opacos con caducidad de una hora, cierre de sesión y limitación persistente de intentos.
- `backend/agent.py`: agente local privilegiado accesible solo por socket Unix al usuario de la API. Validación estricta, comandos sin shell, SQLite, muestreo y aplicación de planes cada 5 s, respaldo y journal de reversión antes de modificar WireGuard.
- `backend/plans.py`: catálogo y contratos persistentes, GB de subida + descarga, días o meses naturales, suspensión automática y calendario fijo de facturación. Ver [reglas y ejemplos](docs/PLANS.md).
- `backend/qos.py`: HTB por IP en wg0 e ifb-wg0. Acepta el formato original de una IP por línea (2/1 Mbps) y el extendido `IP descarga subida`. Actualiza clases sin destruir toda la cola.
- SQLite se eligió para un solo VPS y un escritor serializado, con menos consumo y administración que PostgreSQL. No ejecutar múltiples agentes ni trabajadores que escriban directamente en sus archivos.

## Instalación del servidor

En Contabo, seguir [docs/WEBAPP.md](docs/WEBAPP.md). `docs/OPERATIONS.md` y `deploy/install.sh` corresponden a la instalación original de Miami y se conservan como referencia.

## Pruebas

`cd backend && python -m unittest discover -s tests -v`.
Las pruebas reales de integración deben usar un cliente temporal y comprobar que el peer, perfil y límites de jesus no cambian. No ejecutar reinicios automáticos en producción. Estado y resultados concretos en `docs/VALIDATION.md`.

## Límites conocidos

- Los handshakes recientes estiman actividad; WireGuard no mantiene un concepto de sesión conectada.
- Bytes recibidos por el servidor = subida del cliente; enviados = descarga. Un GB son 1 000 000 000 bytes. Los planes limitan por GB, duración o ambos; clientes sin plan siguen sin cuota. La aplicación del corte se comprueba cada 5 s, no por paquete.
- Historial diario UTC desde la instalación. La primera muestra incluye los contadores actuales de WireGuard; no reconstruye fechas anteriores. Puede perderse tráfico entre una muestra y un reinicio o eliminación externa del peer.
- Un único administrador en esta versión. Alertas dentro del panel, sin notificaciones push en segundo plano.
- Perfiles IPv4 como el cliente original. No se anuncia soporte de túnel IPv6 ni bloqueo de fugas IPv6 del dispositivo.
- No editar WireGuard/QoS simultáneamente fuera del panel. Una configuración externa inesperada requiere revisión y nueva importación controlada.
- La revocación invalida la clave en el servidor; las copias del perfil que ya se hayan entregado no se pueden borrar remotamente.
