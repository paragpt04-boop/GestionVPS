"""Local preview: real API and agent logic, simulated WireGuard. Never run it on a server.

    pip install -r backend/requirements.txt && python web/dev.py
    http://127.0.0.1:8099/control/gestionvps/
"""
import itertools
import os
import pathlib
import sys
import tempfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
TEMP=pathlib.Path(tempfile.mkdtemp(prefix='gestionvps-dev-'))
os.environ.update(GESTIONVPS_WG_DIR=str(TEMP/'wg'),GESTIONVPS_AGENT_STATE=str(TEMP/'agent'),GESTIONVPS_API_STATE=str(TEMP/'api'),
    GESTIONVPS_SERVER_NAME='Simulado',GESTIONVPS_WG_ENDPOINT='203.0.113.9:51821',GESTIONVPS_IMPORT_EXISTING='0')
sys.path.insert(0,str(ROOT/'backend'))
import agent, api, uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
counter=itertools.count()
def command(*args,input=None):
    if args[0]=='wg' and args[-1] in ('genkey','pubkey','public-key'): return f'SIMULADO{next(counter):035d}='
    return '' if args[0]=='wg' else 'simulado'
agent.command=command; agent.apply_qos=lambda rows:None; agent.sync_runtime=lambda:None; agent.collect=lambda:None
def rpc(op,data=None):
    try: return agent.dispatch({'op':op,'data':data or {}})
    except ValueError as error: raise HTTPException(400,str(error))
api.rpc=rpc
(TEMP/'wg').mkdir(); agent.WG.write_text('[Interface]\nPrivateKey = simulado\nAddress = 10.5.0.1/24\n'); agent.initialize()
api.app.dependency_overrides[api.authenticate]=lambda:''
outer=FastAPI()
session={'open':True}
@outer.middleware('http')
async def gate(request:Request,call_next):
    if '/api/' in request.url.path and not session['open']: return JSONResponse({'detail':'Sesión'},401)
    return await call_next(request)
@outer.post('/_dev/session/{value}')
def toggle(value:int): session['open']=bool(value); return session
@outer.post('/_dev/traffic/{name}/{amount}')
def traffic(name:str,amount:int):
    with agent.db() as c:
        c.execute('UPDATE clients SET total_tx=total_tx+? WHERE name=?',(amount,name))
        c.execute("INSERT INTO traffic SELECT date('now'),id,0,? FROM clients WHERE name=? ON CONFLICT(day,client_id) DO UPDATE SET tx=tx+excluded.tx",(amount,name))
    return {}
outer.mount('/control/gestionvps/api',api.app)
outer.mount('/control/gestionvps',StaticFiles(directory=ROOT/'web/static',html=True))
if __name__=='__main__': uvicorn.run(outer,host='127.0.0.1',port=8099,log_level='warning')
