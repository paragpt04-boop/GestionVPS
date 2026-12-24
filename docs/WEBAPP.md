# WebApp de GestiónVPS en Contabo

`web/static/` sustituye a la APK dentro de RED JSUS (`/control/gestionvps/`). Es HTML, CSS y JavaScript sin compilación. Usa la misma API y el mismo agente. La APK sigue funcionando con Miami hasta que se retire.

**Estado: probado con datos simulados. No está instalado en ningún servidor.**

## Probar en local

```sh
pip install -r backend/requirements.txt
python web/dev.py            # http://127.0.0.1:8099/control/gestionvps/
node web/tests/app.test.cjs  # en otra terminal, con Playwright
```

## Diseño en Contabo

- **Interfaz propia `wg-cli`**, red `10.5.0.0/24`, la misma que en Miami. No usa `wg0` ni la red `10.66.66.0/24` del router. Puerto `51821/udp` (asumido libre).
- La API escucha solo en `127.0.0.1:8143` (asumido libre). Nginx la publica en 9444 tras validar la sesión de RED JSUS.
- Los datos del servidor están en `/etc/gestionvps/gestionvps.env`. Sin ese archivo, el backend conserva los valores de Miami.
- `GESTIONVPS_IMPORT_EXISTING=0` deja intactas las conexiones que ya existan en la interfaz.
- El agente no aplica cambios si detecta una conexión activa que no esté guardada en la configuración, porque la perdería.

## Antes de instalar

Contabo ya tiene una instalación en `/opt/jsus/gestionvps` con los servicios `gestionvps-api` y `gestionvps-agent`. Comprobar en solo lectura sus unidades, rutas, base de datos y quién usa el puerto 8443. Decidir si se sustituye. No ejecutar `deploy/install.sh` en Contabo: está escrito para Miami.

## Cambios en el panel

1. `/etc/jsus-center/vpn`: clave aleatoria de 32 bytes, root 600. Añadir `LoadCredential=center-vpn:/etc/jsus-center/vpn` a `jsus-center.service`.
2. `gate.py`: añadir `'/check/vpn'` a la lista de rutas permitidas.
3. Nginx: `deploy/contabo/nginx-gestionvps.snippet`.
4. Al final, en `nav.js`, cambiar el `null` de la entrada `vpn` por `'/control/gestionvps/'` y regenerar con `build.py`.

## Migrar los clientes de Miami

| Dato | ¿Se conserva? |
|---|---|
| Nombre, plan, saldo, vencimiento, historial, velocidad | Sí, están en `state.sqlite` |
| IP, claves y PSK | Sí |
| Clave del servidor | Sí, se usa en `wg-cli` |
| Dirección del servidor (Endpoint) | Cambia: la app la escribe como IP de Miami, no como dominio |

Las claves privadas de los clientes no están en la base, solo en `clientes/*.conf`. Hay que copiar ambos. Un cliente sin `.conf` guardado conserva su acceso, pero debe cambiar el Endpoint a mano.

`tools/prepare_migration.py` crea los archivos de Contabo a partir de un respaldo, sin tocar servidores:

```sh
sudo python3 tools/prepare_migration.py /root/respaldo-miami /root/migracion-contabo --endpoint 157.173.201.199:51821
```

Orden:

1. Respaldo de los dos servidores.
2. Preparar e instalar la copia en Contabo. Miami sigue atendiendo a todos.
3. Prueba con **un** cliente: cambiar solo su Endpoint. Comprobar conexión, IP de salida, velocidad y consumo.
4. Corte: detener el agente de Miami, repetir la copia para no perder consumo y activar Contabo.
5. Entregar los perfiles nuevos. Como transición, Miami puede reenviar su `51820/udp` a Contabo y los clientes no tocan nada, pero dependen de Miami mientras dure.

**Reversión:** hasta el paso 4, devolver el Endpoint del cliente de prueba. Después, quitar el reenvío y arrancar el agente de Miami. El consumo hecho en Contabo no vuelve solo a Miami.

No atender el mismo cliente en los dos servidores a la vez: el consumo se contaría por separado.
