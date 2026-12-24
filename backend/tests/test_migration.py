import pathlib
import shutil
import sys
import unittest
from unittest.mock import patch
import agent
import plans
import test_agent
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[2]/'tools'))
from prepare_migration import prepare

class Migration(test_agent.Transactions):
    def test_client_keeps_account_plan_keys_and_address(self):
        root=pathlib.Path(self.temp.name); source=root/'backup'; source.mkdir()
        with patch.object(agent,'apply_qos'),patch.object(agent,'sync_runtime'):
            plan=agent.dispatch({'op':'plan_create','data':{'name':'Mensual','duration':1,'unit':'months','quota_bytes':5_000_000_000}})['id']
            agent.mutate('subscription',{'id':self.id,'operation':'assign','plan_id':plan})
        profile=agent.CLIENTS/'jesus.conf'
        profile.write_text(profile.read_text()+'\n[Peer]\nPublicKey = fake-server-public\nEndpoint = 198.51.100.7:51820\n')
        with agent.db() as c:
            c.execute('UPDATE clients SET total_rx=1000000000'); row=c.execute('SELECT * FROM clients').fetchone(); before=plans.status(c,row)
        shutil.copy2(agent.ROOT/'state.sqlite',source); (source/'wg0.conf').write_text(agent.WG.read_text()+'\n[Peer]\nPublicKey = outsider\nAllowedIPs = 10.5.0.8/32\n'); shutil.copytree(agent.CLIENTS,source/'clientes')
        result=prepare(source,root/'out','203.0.113.9:51821','wg-gvps','eth0',clients_dir=str(root/'out/wireguard/gvps-clientes'))
        self.assertEqual((result['clients'],result['endpoints'],result['manual']),(1,{'198.51.100.7':1},[]))
        self.assertEqual((root/'out/wireguard/gvps-clientes/jesus.conf').read_text(),profile.read_text().replace('198.51.100.7:51820','203.0.113.9:51821'))
        conf=(root/'out/wireguard/wg-gvps.conf').read_text()
        for text in ('PrivateKey = fake-server','ListenPort = 51821','PresharedKey = fake-test-only','AllowedIPs = 10.5.0.2/32'): self.assertIn(text,conf)
        self.assertNotIn('outsider',conf); self.assertEqual(result['unmanaged_peers'],1)
        with patch.object(agent,'ROOT',root/'out/agent'),patch.object(agent,'WG',root/'out/wireguard/wg-gvps.conf'),\
             patch.object(agent,'QOS',root/'out/wireguard/gvps-qos.txt'),patch.object(agent,'CLIENTS',root/'out/wireguard/gvps-clientes'):
            agent.initialize()
            with agent.db() as c:
                moved=c.execute('SELECT * FROM clients').fetchone()
                self.assertEqual(dict(moved)|{'profile':''},dict(row)|{'profile':''}); self.assertEqual(plans.status(c,moved),before)
            self.assertIn('203.0.113.9:51821',agent.dispatch({'op':'profile','data':{'id':self.id}})['config'])
        with self.assertRaises(OSError): prepare(source,root/'out','203.0.113.9:51821','wg-gvps','eth0')
