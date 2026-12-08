#!/usr/bin/env python3
"""Extract the C1/C3/C4/C5/C6/C7 verdict fields from the raw r190-w1 captures."""
import json, os, sys

E = os.path.dirname(os.path.abspath(__file__))


def load(name):
    with open(os.path.join(E, name)) as f:
        return json.load(f)


def err(name):
    d = load(name)
    return d["result"].get("error") or {}


def nested(e):
    return (e.get("details") or {}).get("cause", {}).get("details") or {}


def ops(name):
    d = load(name)
    return {k: json.loads(v) for k, v in d["tables"]["operations"].items()}


def dump(name, obj):
    with open(os.path.join(E, name), "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False, sort_keys=True)
        f.write("\n")


root = open(os.path.join(E, "C-root.txt")).read().strip()
c2root = open(os.path.join(E, "C6-root.txt")).read().strip()
c7root = open(os.path.join(E, "C7-root.txt")).read().strip()

# --- C1 -------------------------------------------------------------------
e1 = err("C1-member-create.json")
n1 = nested(e1)
dump("C1-verdict.json", {
    "http": 200,
    "ok": False,
    "outerCode": e1.get("code"),
    "causeCode": n1.get("causeCode"),
    "causeName": n1.get("causeName"),
    "providerCode": n1.get("providerCode"),
    "instanceId": n1.get("instanceId"),
    "message": e1.get("message"),
})

# --- C3 -------------------------------------------------------------------
after = ops("C3-domain-after-member.json")
before = ops("C3-domain-before-member.json")
croot_ops = {k: v for k, v in after.items()
             if v.get("intent", {}).get("payload", {}).get("rootSessionId") == root}
op = next(iter(croot_ops.values()))
op_id = op.get("operationId")
dump("C3-verdict.json", {
    "operationsBefore": len(before),
    "operationsAfter": len(after),
    "operationId": op_id,
    "phase": op.get("phase"),
    "generation": op.get("generation"),
    "hasChildSessionId": "childSessionId" in op,
    "failureDiagnostic": op.get("failureDiagnostic"),
    "intent": op.get("intent"),
    "rawRow": op,
})

# --- C4 -------------------------------------------------------------------
e4 = err("C4-replay-TK1.json")
n4 = nested(e4)
e42 = err("C4-replay2-TK1.json")
n42 = nested(e42)
diag3 = op.get("failureDiagnostic")
d4 = ops("C4-domain-after-replay.json")
d42 = ops("C4-domain-after-replay2.json")
d5 = ops("C5-domain-after-new-token.json")
dump("C4-verdict.json", {
    "sameTokenOuterCode": e4.get("code"),
    "isDurableWriteFailed": e4.get("code") == "TEAM_RUNTIME_DURABLE_WRITE_FAILED",
    "isInternalError": e4.get("code") == "internal-error",
    "providerCode": n4.get("providerCode"),
    "operationId": n4.get("operationId"),
    "operationIdMatchesC3": n4.get("operationId") == op_id,
    "failureDiagnostic": n4.get("failureDiagnostic"),
    "diagnosticByteIdenticalToC3": n4.get("failureDiagnostic") == diag3,
    "message": e4.get("message"),
    "operationsAfterReplay": len(d4),
    "operationsUnchanged": len(d4) == len(after),
    "secondReplayOuterCode": e42.get("code"),
    "secondReplayProviderCode": n42.get("providerCode"),
    "secondReplayOperationId": n42.get("operationId"),
    "secondReplayDiagnosticIdentical": n42.get("failureDiagnostic") == diag3,
    "operationsAfterSecondReplay": len(d42),
})

# --- C5 -------------------------------------------------------------------
e5 = err("C5-new-token.json")
n5 = nested(e5)
new_ops = {k: v for k, v in d5.items() if k not in d4}
dump("C5-verdict.json", {
    "outerCode": e5.get("code"),
    "causeCode": n5.get("causeCode"),
    "causeName": n5.get("causeName"),
    "newOperations": {k: {"phase": v.get("phase"),
                          "failureDiagnostic": v.get("failureDiagnostic")}
                      for k, v in new_ops.items()},
    "operationsBefore": len(d4),
    "operationsAfter": len(d5),
})

# --- C6 -------------------------------------------------------------------
e6 = err("C6-member-create-2.json")
n6 = nested(e6)
d6 = ops("C6-domain-after.json")
dump("C6-verdict.json", {
    "teamCreateOk": load("C6-team-create-2.json")["result"].get("ok"),
    "memberCreateOuterCode": e6.get("code"),
    "causeCode": n6.get("causeCode"),
    "isQuotaExceeded": e6.get("code") == "TEAM_RUNTIME_QUOTA_EXCEEDED"
    or n6.get("causeCode") == "QUOTA_EXCEEDED",
    "operationsAdded": len(d6) - len(d5),
    "rootSessionId": c2root,
    "message": e6.get("message"),
})

# --- C7 -------------------------------------------------------------------
d7 = ops("C7-domain-after.json")
c7ops = {k: v for k, v in d7.items()
         if v.get("intent", {}).get("payload", {}).get("rootSessionId") == c7root}
d6 = ops("C6-domain-after.json")
dump("C7-verdict.json", {
    "teamCreateOk": load("C7-team-create.json")["result"].get("ok"),
    "memberCreateOk": load("C7-member-create.json")["result"].get("ok"),
    "memberCreateOutcome": load("C7-member-create.json")["result"].get("value", {}).get("data", {}).get("outcome"),
    "teamOperations": {k: {"phase": v.get("phase"), "instanceId": v.get("intent", {}).get("payload", {}).get("instanceId")}
                       for k, v in c7ops.items()},
    "preparedRowsForTeam": [k for k, v in c7ops.items() if v.get("phase") == "PREPARED"],
    "globalPreparedRows": [k for k, v in d7.items() if v.get("phase") == "PREPARED"],
    "operationsAdded": len(d7) - len(d6),
})
print("wrote C1/C3/C4/C5/C6/C7 verdicts")
