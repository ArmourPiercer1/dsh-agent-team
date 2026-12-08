#!/usr/bin/env python3
"""RPC helper for r189-w4.

usage: rpc.py <base> <endpoint: api|team-remote> <method> <params-json-file|-> <out-file> [version]

Env: DSH_TOKEN (from boot log; never printed).
Writes raw response body bytes to out-file, prints a short status line.
"""
import json, os, sys, urllib.request, http.cookiejar

base = sys.argv[1].rstrip('/')
endpoint = sys.argv[2]
method = sys.argv[3]
payload_file = sys.argv[4]
out_file = sys.argv[5]
version = int(sys.argv[6]) if len(sys.argv) > 6 else None

token = os.environ['DSH_TOKEN']
cj = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

login = urllib.request.Request(base + '/?token=' + token)
with opener.open(login, timeout=20) as r:
    r.read()

args = json.load(open(payload_file)) if payload_file != '-' else {}
if endpoint == 'api':
    body = {"type": "client-request", "rpcId": "rpc-" + os.urandom(6).hex(),
            "method": method, "payload": {"args": args}}
    url = base + '/api/' + method
else:
    body = {"type": "client-request", "rpcId": "rpc-" + os.urandom(6).hex(),
            "method": method, "payload": {"version": version, "params": args}}
    url = base + '/team-remote/' + method

req = urllib.request.Request(url, data=json.dumps(body).encode(),
                             headers={'content-type': 'application/json'})
try:
    with opener.open(req, timeout=120) as r:
        raw = r.read()
        code = r.status
except urllib.error.HTTPError as e:
    raw = e.read()
    code = e.code

open(out_file, 'wb').write(raw)
try:
    j = json.loads(raw)
    res = j.get('result', j)
    ok = res.get('ok')
    if ok is False:
        err = res.get('error') or {}
        print(f"HTTP {code} ok=false code={err.get('code')} out={out_file}")
    else:
        v = res.get('value') if isinstance(res, dict) else None
        keys = list(v.keys())[:8] if isinstance(v, dict) else type(v).__name__
        print(f"HTTP {code} ok={ok} keys={keys} out={out_file}")
except Exception as e:
    print(f"HTTP {code} non-json ({e}) out={out_file}")
