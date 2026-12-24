# WebApp de GestiónVPS en Contabo

`web/static/` sustituye a la APK dentro de RED JSUS (`/control/gestionvps/`). Es HTML, CSS y JavaScript sin compilación. Usa la misma API y el mismo agente. El código de la APK se retiró del repositorio en diciembre de 2026.

**Estado:** instalada en Contabo el 2026-12-24 (commit `7b00b1f`). Pendiente: prueba con la sesión real del titular y migración de clientes. `gate.py` y `native.js` del servidor llevan cambios que las copias de `unificado/` no tienen: incorporarlos antes de volver a publicar el panel.

## Probar en local

```sh
pip install -r backend/requirements.txt
python web/dev.py            # http://127.0.0.1:8099/control/gestionvps/
node web/tests/app.test.cjs  # en otra terminal, con Playwright
```

## Contabo: lo que ya existe

Comprobado en solo lectura el 2026-12-24. `/opt/jsus/gestionvps` ejecuta el mismo backend que Miami; solo cambian valores fijos, que ahora van en `gestionvps.env`. Tiene 0 clientes.

| Elemento | Valor |
|---|---|
| Interfaz y puerto | `wg-gvps`, `51830/udp`, abierto en ufw |
| Red | `10.70.0.0/24` |
| Servicios | `gestionvps-api`, `gestionvps-agent`, `gvps-qos` |
| Túneles que no se tocan | `wg-pc` (10.66.66.0/24) y `wg-mikrotik` (10.88.88.0/30) |

No ejecutar `deploy/install.sh` en Contabo: está escrito para Miami.

## Instalar la WebApp

1. Respaldo de `/opt/jsus/gestionvps`, `/etc/wireguard`, `/opt/jsus/control-center`, Nginx, unidades systemd y bases SQLite (con la copia en línea de SQLite).
2. Copiar `backend/` y `web/` a `/opt/jsus/gestionvps/app/`. Crear `etc/gestionvps.env` y los drop-ins de `deploy/contabo/`. **Agente, API y `gvps-qos` necesitan el archivo de entorno**; sin él usarían los valores de Miami.
3. Crear `/etc/jsus-center/vpn`: 32 bytes aleatorios, root 600. Añadir `LoadCredential=center-vpn:/etc/jsus-center/vpn` a `jsus-center.service`.
4. En `gate.py`, añadir `'/check/vpn'` a las rutas permitidas.
5. Añadir `nginx-gestionvps.snippet` a la configuración viva. `nginx -t` antes de recargar.
6. Probar con un cliente temporal y eliminarlo.
7. Cambiar el menú: en `nav.js`, el `null` de `vpn` por `'/control/gestionvps/'` y regenerar con `build.py`.

**Reversión:** restaurar esos archivos y recargar los servicios.

No crear clientes definitivos en Contabo antes de migrar: la migración sustituye la base, la red y la clave de `wg-gvps`.

## Migrar los clientes de Miami

Miami tiene 8 clientes, todos con `.conf` guardado y Endpoint por IP. Conservan nombre, plan, saldo, vencimiento, historial, velocidad, IP y claves. Solo cambia el Endpoint.

```sh
sudo python3 tools/prepare_migration.py /root/respaldo-miami /root/migracion-contabo --endpoint 157.173.201.199:51830
```

La herramienta trabaja con un respaldo y crea una carpeta nueva. No toca servidores.

- `wg-gvps` pasa a la clave de servidor de Miami y a la red `10.5.0.0/24`. Cambiar `GESTIONVPS_WG_NETWORK` y añadir en ufw el reenvío de `10.5.0.0/24` hacia `eth0`.
- La conexión `10.5.0.8` de Miami no pertenece a GestiónVPS: da acceso a WinBox a través de Miami. No se copia y debe seguir allí.
- En Miami hay servicios que escuchan en `10.5.0.1` (9720, 9721 y 49374). Un cliente migrado dejará de alcanzarlos en esa dirección. Comprobar quién los usa.
- `et_miami` y `PCet` llegan a Miami desde la IP de Contabo. Averiguar por qué antes de migrarlos y dejarlos para el final.

Orden:

1. Respaldo de los dos servidores.
2. Preparar e instalar la copia en Contabo. Miami sigue atendiendo a todos.
3. Prueba con **un** cliente: cambiar solo su Endpoint. Comprobar conexión, IP de salida, velocidad y consumo.
4. Corte: detener el agente de Miami, repetir la copia para no perder consumo y activar Contabo.
5. Entregar los perfiles nuevos. Como transición, Miami puede reenviar el tráfico de esos clientes, pero su `51820/udp` también atiende a `10.5.0.8`: reenviar el puerto completo cortaría ese acceso.

**Reversión:** hasta el paso 4, devolver el Endpoint del cliente de prueba. Después, arrancar el agente de Miami y devolver los Endpoint. El consumo hecho en Contabo no vuelve solo a Miami.
