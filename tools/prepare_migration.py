"""Prepare the files that move existing VPN clients to another server.

Reads a protected backup folder and writes a NEW folder. It never contacts a server
or changes a running service. Clients keep their name, plan, balance, dates, IP, keys
and PSK; only the Endpoint of their profile changes.

SOURCE must contain: state.sqlite, wg0.conf and clientes/ (the speed file is rebuilt).
The output contains private keys: root only, never in Git, chat or tickets.
"""
import argparse
import collections
import contextlib
import ipaddress
import os
import pathlib
import re
import sqlite3
import sys

def fields(text): return dict(re.findall(r'(?m)^\s*(\w+)\s*=\s*(.*?)\s*$',text))

def write(path,text):
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f: f.write(text)

def prepare(source,output,endpoint,interface,egress,clients_dir='/etc/wireguard/gvps-clientes',qos_name='gvps-qos.txt'):
    folder=pathlib.PurePosixPath(clients_dir).name
    host,_,port=endpoint.rpartition(':')
    if not re.fullmatch(r'[A-Za-z0-9.-]+',host) or not port.isdigit() or not 0<int(port)<65536: raise ValueError('Endpoint: usa host:puerto')
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,11}',interface) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,15}',egress): raise ValueError('Interfaz inválida')
    source,output=pathlib.Path(source),pathlib.Path(output)
    original=re.split(r'(?m)^\[Peer\]\s*$',(source/'wg0.conf').read_text())
    server=fields(original[0]); network=ipaddress.ip_interface(server['Address'].split(',')[0].strip()).network
    if not server.get('PrivateKey') or network.prefixlen!=24: raise ValueError('wg0.conf: se esperaba clave privada y red /24')
    peers={fields(p).get('PublicKey') for p in original[1:]}
    output.mkdir(mode=0o700); (output/'wireguard'/folder).mkdir(parents=True,mode=0o700); (output/'agent').mkdir(mode=0o700)
    database=output/'agent/state.sqlite'; write(database,'')
    with contextlib.closing(sqlite3.connect((source/'state.sqlite').resolve().as_uri()+'?mode=ro',uri=True)) as old, contextlib.closing(sqlite3.connect(database)) as new:
        old.backup(new); new.row_factory=sqlite3.Row
        if new.execute('PRAGMA integrity_check').fetchone()[0]!='ok': raise ValueError('state.sqlite está dañada')
        if new.execute('PRAGMA user_version').fetchone()[0]!=3: raise ValueError('state.sqlite: versión de datos no admitida')
        clients=new.execute('SELECT * FROM clients WHERE deleted=0 ORDER BY ip').fetchall()
        endpoints=collections.Counter(); manual=[]; missing=[]
        for c in clients:
            if ipaddress.ip_address(c['ip']) not in network: raise ValueError(f'{c["name"]}: IP fuera de la red')
            if not (c['suspended'] or c['plan_blocked']) and c['public_key'] not in peers: missing.append(c['name'])
            profile=source/'clientes'/pathlib.Path(c['profile']).name if c['profile'] else None
            if not profile or not profile.is_file():
                manual.append(c['name']); new.execute("UPDATE clients SET profile='' WHERE id=?",(c['id'],)); continue
            text=profile.read_text(); old_host=fields(text).get('Endpoint','').rpartition(':')[0]
            if not old_host: raise ValueError(f'{c["name"]}: perfil sin Endpoint')
            endpoints[old_host]+=1
            write(output/'wireguard'/folder/profile.name,re.sub(r'(?m)^\s*Endpoint\s*=.*$','Endpoint = '+endpoint,text))
            new.execute('UPDATE clients SET profile=? WHERE id=?',(f'{clients_dir}/{profile.name}',c['id']))
        if missing: raise ValueError('Clientes activos que faltan en wg0.conf: '+', '.join(missing))
        known={r[0] for r in new.execute('SELECT public_key FROM clients')}
        counts={t:new.execute(f'SELECT count(*) FROM {t}').fetchone()[0] for t in ('plans','subscriptions','traffic')}
        new.commit()
    rule=f'iptables -{{0}} FORWARD -i %i -j ACCEPT; iptables -{{0}} FORWARD -o %i -j ACCEPT; iptables -t nat -{{0}} POSTROUTING -s {network} -o {egress} -j MASQUERADE'
    head=f'[Interface]\nPrivateKey = {server["PrivateKey"]}\nAddress = {server["Address"]}\nListenPort = {port}\n'
    if 'MTU' in server: head+=f'MTU = {server["MTU"]}\n'
    head+=f'PostUp = {rule.format("A")}\nPostDown = {rule.format("D")}\n'
    write(output/'wireguard'/(interface+'.conf'),head+''.join('\n[Peer]\n'+p.strip()+'\n' for p in original[1:] if fields(p).get('PublicKey') in known))
    write(output/'wireguard'/qos_name,''.join(f'{c["ip"]} {c["down"]} {c["up"]}\n' for c in clients))
    return {'clients':len(clients),'suspended':sum(bool(c['suspended'] or c['plan_blocked']) for c in clients),**counts,
            'endpoints':dict(endpoints),'manual':manual,'unmanaged_peers':len(peers-known),'network':str(network)}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('source');p.add_argument('output')
    p.add_argument('--endpoint',required=True,help='host:puerto UDP del servidor nuevo')
    p.add_argument('--interface',default='wg-gvps');p.add_argument('--egress',default='eth0')
    a=p.parse_args(); os.umask(0o077)
    try: r=prepare(a.source,a.output,a.endpoint,a.interface,a.egress)
    except (ValueError,KeyError,OSError,sqlite3.Error) as error: sys.exit(f'No se ha preparado la migración: {error}')
    print(f'Clientes: {r["clients"]} ({r["suspended"]} suspendidos) · planes: {r["plans"]} · suscripciones: {r["subscriptions"]} · días de tráfico: {r["traffic"]}')
    print('Dirección actual en sus perfiles:',r['endpoints'])
    print('Sin perfil guardado, hay que cambiar su Endpoint a mano:',', '.join(r['manual']) or 'ninguno')
    print('Conexiones ajenas a GestiónVPS que NO se copian:',r['unmanaged_peers'],'· red:',r['network'])
