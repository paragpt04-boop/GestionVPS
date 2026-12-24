"""Idempotent HTB updates; accepts the original one-column QoS file."""
import ipaddress
import pathlib
import subprocess
import sys

from config import IFB, INTERFACE, NETWORK, UNMANAGED_RATE, WG_DIR

def parse(text):
    rows = []
    seen = set()
    for line in text.splitlines():
        line = line.split('#', 1)[0].strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) not in (1, 3):
            raise ValueError('QoS: expected IP or IP download upload')
        ip = ipaddress.ip_address(parts[0])
        if ip not in NETWORK or not 2 <= int(str(ip).split('.')[-1]) <= 254 or str(ip) in seen:
            raise ValueError('QoS: invalid or duplicate IP')
        down, up = (2, 1) if len(parts) == 1 else tuple(int(v) for v in parts[1:])
        if not (1 <= down <= 1000 and 1 <= up <= 1000):
            raise ValueError('QoS: rates must be 1..1000 Mbps')
        seen.add(str(ip)); rows.append((str(ip), down, up))
    return rows

def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True, timeout=15).stdout

def apply(rows):
    run('ip', 'link', 'show', INTERFACE)
    run('modprobe', 'ifb')
    if subprocess.run(['ip','link','show',IFB],capture_output=True).returncode:
        run('ip','link','add',IFB,'type','ifb')
    run('ip','link','set',IFB,'up')
    for dev, handle in [(INTERFACE,'1'),(IFB,'2')]:
        current = run('tc','qdisc','show','dev',dev)
        if f'qdisc htb {handle}:' not in current:
            # Refuse to overwrite an unrelated root queue.
            default_queue = 'qdisc noqueue ' in current or (dev == IFB and 'qdisc fq_codel 0:' in current)
            if ' root ' in current and not default_queue:
                raise RuntimeError('Unexpected root qdisc; manual review required')
            run('tc','qdisc','replace','dev',dev,'root','handle',handle+':','htb','default','999')
        run('tc','class','replace','dev',dev,'parent',handle+':','classid',handle+':999','htb','rate',UNMANAGED_RATE,'ceil',UNMANAGED_RATE)
    for ip, down, up in rows:
        n = str(int(ip.split('.')[-1]))
        for dev, handle, direction, rate in [(INTERFACE,'1','dst',down),(IFB,'2','src',up)]:
            run('tc','class','replace','dev',dev,'parent',handle+':','classid',handle+':'+n,'htb','rate',f'{rate}mbit','ceil',f'{rate}mbit')
            current=run('tc','filter','show','dev',dev,'parent',handle+':','protocol','ip','pref',n)
            match=f'match {int(ipaddress.ip_address(ip)):08x}/ffffffff at '+('16' if direction=='dst' else '12')
            if match not in current or f'flowid {handle}:{n} ' not in current:
                if current.strip():
                    run('tc','filter','del','dev',dev,'parent',handle+':','protocol','ip','pref',n)
                # u32 allocates a distinct hash table per priority. Never reuse
                # 800::800 for multiple clients: that silently misclassifies them.
                run('tc','filter','add','dev',dev,'parent',handle+':','protocol','ip','prio',n,'u32','match','ip',direction,ip+'/32','flowid',handle+':'+n)
    if 'ingress ffff:' not in run('tc','qdisc','show','dev',INTERFACE):
        run('tc','qdisc','add','dev',INTERFACE,'handle','ffff:','ingress')
    ingress=run('tc','filter','show','dev',INTERFACE,'parent','ffff:','protocol','ip','pref','10')
    if 'device '+IFB not in ingress:
        if ingress.strip():run('tc','filter','del','dev',INTERFACE,'parent','ffff:','protocol','ip','pref','10')
        run('tc','filter','add','dev',INTERFACE,'parent','ffff:','protocol','ip','prio','10','u32','match','u32','0','0','action','mirred','egress','redirect','dev',IFB)

if __name__ == '__main__':
    apply(parse((WG_DIR/'qos-clientes.txt').read_text()))
