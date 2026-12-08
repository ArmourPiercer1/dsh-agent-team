#!/usr/bin/env bash
f="$1"; o="$2"; python3 - "$f" "$o" <<PY
import sys
raw=open(sys.argv[1]).read()
body,_,http=raw.rpartition("\nHTTP=")
open(sys.argv[2],"w").write(body if body else raw)
print("HTTP="+http.strip())
PY
