"""Settings of a second server and access through the RED JSUS session."""
import hashlib
import hmac
import ipaddress
import os
import pathlib
import tempfile
import time
import unittest
from unittest.mock import patch
import agent
import center
import config
import qos

ROUTER='[Interface]\nPrivateKey = fake-server\nAddress = 10.66.66.1/24\n\n[Peer]\nPublicKey = router\nAllowedIPs = 10.66.66.2/32, 192.168.0.0/16\n'

class Contabo(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); root=pathlib.Path(self.temp.name)
        network=ipaddress.ip_network('10.66.66.0/24')
        self.commands=[]
        def command(*args,input=None):
            self.commands.append(args)
            return {'genkey':'private-new','pubkey':'public-new'}.get(args[1],'router' if args[-1]=='peers' else 'server-public')
        self.patches=[patch.object(agent,'ROOT',root/'state'),patch.object(agent,'WG',root/'wg0.conf'),
            patch.object(agent,'QOS',root/'qos.txt'),patch.object(agent,'CLIENTS',root/'clients'),
            patch.object(agent,'collect'),patch.object(agent,'apply_qos'),patch.object(agent,'sync_runtime'),
            patch.object(agent,'command',command),patch.object(config,'NETWORK',network),patch.object(qos,'NETWORK',network),
            patch.object(config,'ENDPOINT','203.0.113.9:51820'),patch.object(config,'IMPORT_EXISTING',False)]
        for p in self.patches:p.start()
        agent.WG.write_text(ROUTER); agent.initialize()
    def tearDown(self):
        for p in reversed(self.patches):p.stop()
        self.temp.cleanup()
    def test_client_files_use_this_server_and_router_is_untouched(self):
        self.assertEqual(agent.dispatch({'op':'plans'}),[])
        identifier=agent.mutate('create',{'name':'Ana','download_mbps':5,'upload_mbps':2})['id']
        profile=(agent.CLIENTS/(identifier+'.conf')).read_text()
        self.assertIn('Address = 10.66.66.3/32',profile); self.assertIn('Endpoint = 203.0.113.9:51820',profile)
        self.assertIn('AllowedIPs = 10.66.66.2/32, 192.168.0.0/16',agent.WG.read_text())
        self.assertEqual(agent.QOS.read_text(),'10.66.66.3 5 2\n')
        agent.mutate('delete',{'id':identifier})
        self.assertFalse((agent.CLIENTS/(identifier+'.conf')).exists())
        self.assertIn('PublicKey = router',agent.WG.read_text())
    def test_refuses_to_drop_peers_added_by_hand(self):
        agent.WG.write_text(ROUTER.split('\n\n[Peer]')[0]+'\n')
        with self.assertRaises(ValueError): agent.mutate('create',{'name':'Ana'})
        self.assertFalse(list(agent.CLIENTS.iterdir()))

class CenterAccess(unittest.TestCase):
    def test_signature_scope_and_expiry(self):
        def sign(scope,key,at):
            message=f'cc1.{int(at)}.'+'a'*32
            return message+'.'+hmac.digest(key,(scope+':'+message).encode(),'sha256').hex()[:48]
        with tempfile.TemporaryDirectory() as folder:
            key=b'k'*32; (pathlib.Path(folder)/'center-vpn').write_bytes(key); now=time.time()
            self.assertFalse(center.verify(sign('vpn',key,now)))
            with patch.dict(os.environ,{'CREDENTIALS_DIRECTORY':folder}):
                self.assertTrue(center.verify(sign('vpn',key,now)))
                for bad in ('',sign('tv',key,now),sign('vpn',b'x'*32,now),sign('vpn',key,now-60),'cc1.x.y.z'):
                    self.assertFalse(center.verify(bad))

if __name__=='__main__': unittest.main()
