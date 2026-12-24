"""Per-server settings. Defaults keep the original Miami installation unchanged."""
import ipaddress
import os
import pathlib
import re

def _get(name, default): return os.environ.get('GESTIONVPS_'+name) or default

SERVER_NAME=_get('SERVER_NAME','Miami')
INTERFACE=_get('WG_INTERFACE','wg0')
IFB=_get('IFB_INTERFACE','ifb-'+INTERFACE)
NETWORK=ipaddress.ip_network(_get('WG_NETWORK','10.5.0.0/24'))
ENDPOINT=_get('WG_ENDPOINT','107.178.51.31:51820')
DNS=_get('WG_DNS','1.1.1.1')
WG_DIR=pathlib.Path(_get('WG_DIR','/etc/wireguard'))
QOS_FILE=pathlib.Path(_get('QOS_FILE',str(WG_DIR/'qos-clientes.txt')))
CLIENTS_DIR=pathlib.Path(_get('CLIENTS_DIR',str(WG_DIR/'clientes')))
AGENT_STATE=pathlib.Path(_get('AGENT_STATE','/var/lib/gestionvps-agent'))
API_STATE=pathlib.Path(_get('API_STATE','/var/lib/gestionvps-api'))
SOCKET=_get('SOCKET','/run/gestionvps/agent.sock')
API_URL=_get('API_URL','https://107.178.51.31:8443')
SERVICES=_get('SERVICES',f'wg-quick@{INTERFACE},wg-qos').split(',')
# Traffic of peers that this panel does not manage (for example a router tunnel).
UNMANAGED_RATE=_get('UNMANAGED_RATE','128kbit')
# '0' leaves peers already present in the configuration untouched and unmanaged.
IMPORT_EXISTING=_get('IMPORT_EXISTING','1')=='1'

if NETWORK.version!=4 or NETWORK.prefixlen!=24: raise SystemExit('GESTIONVPS_WG_NETWORK: solo redes IPv4 /24')
if not re.fullmatch(r'[A-Za-z0-9_.-]{1,11}',INTERFACE): raise SystemExit('GESTIONVPS_WG_INTERFACE inválida')
if not re.fullmatch(r'\d{1,5}[kmg]bit',UNMANAGED_RATE): raise SystemExit('GESTIONVPS_UNMANAGED_RATE inválida')

def host(number): return str(NETWORK.network_address+number)
