"""Verify short-lived assertions signed by the RED JSUS gateway (scope: vpn).

Same format as /opt/jsus/control-center/sso.py. Without the systemd credential
this access method stays disabled and only the original login works.
"""
import hashlib
import hmac
import os
import pathlib
import time

SCOPE='vpn'

def verify(token):
    folder=os.environ.get('CREDENTIALS_DIRECTORY')
    if not folder or not token or not token.startswith('cc1.') or len(token)>100: return False
    try:
        key=(pathlib.Path(folder)/('center-'+SCOPE)).read_bytes()
        prefix,stamp,nonce,signature=token.split('.')
        if len(key)<16 or len(nonce)!=32 or not -2<=time.time()-int(stamp)<=20: return False
        expected=hmac.digest(key,f'{SCOPE}:{prefix}.{stamp}.{nonce}'.encode(),'sha256').hex()[:48]
        return hmac.compare_digest(signature,expected)
    except (OSError,ValueError,TypeError): return False
