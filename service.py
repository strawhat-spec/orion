import re

PORT = 8104
ROUTES = {"/api/runs": "run", "/api/retry": "retry", "/api/decision": "decide",
          "/api/trace": "trace", "/api/export": "export"}
# helpers
class Invalid(ValueError):
    """A message safe to display in the local UI."""


def field(p, key, limit):
    value = p.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise Invalid(f"Enter {key} (1–{limit} characters).")
    return value.strip()


def rows(db, sql, args=()):
    return [dict(row) for row in db.execute(sql, args)]



def log(db, key, agent, message):
    db.execute("INSERT INTO trace(run,agent,message) VALUES (?,?,?)", (key, agent, message))


def pipeline(db, key, goal, notes):
    log(db, key, "Planner", "Collect related notes, rank, verify and draft.")
    tokens = lambda s: set(re.findall(r"\w{3,}", s.lower())) - {"the", "and", "for", "what", "are", "about"}
    terms = tokens(goal)
    corpus = {i: s.strip() for i, s in enumerate(notes.splitlines(), 1) if s.strip()}
    ranked = sorted(corpus, key=lambda i: -len(terms & tokens(corpus[i])))
    hits = [i for i in ranked if terms & tokens(corpus[i])]
    log(db, key, "Research", f"{len(hits)} matching notes from {len(corpus)}.")
    selected = []
    for i in hits:
        if corpus[i] not in [s for _, s in selected]:
            selected.append((i, corpus[i]))
        if len(selected) == 5:
            break
    log(db, key, "Analysis", f"Selected {len(selected)} distinct passages by keyword overlap.")
    if not selected or not all(corpus.get(i) == s for i, s in selected):
        log(db, key, "Verifier", "No supported draft. Revise the notes and retry.")
        status, draft = "Failed", ""
    else:
        log(db, key, "Verifier", "All cited lines match local input. Factual accuracy requires review.")
        status = "Pending"
        draft = goal+"\n\n"+"\n".join(f"[Line {i}] {s}" for i, s in selected)
        log(db, key, "Reporter", "Draft awaiting human approval.")
    db.execute("UPDATE runs SET notes=?,status=?,draft=? WHERE id=?", (notes, status, draft, key))


def execute(db, action, p):
    if action == "state":
        return rows(db, "SELECT id,goal,status,revision FROM runs ORDER BY id DESC LIMIT 80")
    if action == "run":
        goal, notes = field(p, "goal", 180), field(p, "notes", 12000)
        key = db.execute("INSERT INTO runs(goal) VALUES (?)", (goal,)).lastrowid
        pipeline(db, key, goal, notes)
    else:
        key = int(p["id"])
        run = db.execute("SELECT * FROM runs WHERE id=?", (key,)).fetchone()
        if not run:
            raise Invalid("Unknown run.")
        if action in ("decide", "retry", "export") and p.get("revision") != run["revision"]:
            raise Invalid("Stale revision. Reload this run.")
        if action == "retry":
            if run["status"] not in ("Failed", "Rejected") or run["revision"] >= 5:
                raise Invalid("Retry requires a failed or rejected run below five attempts.")
            db.execute("UPDATE runs SET revision=revision+1 WHERE id=?", (key,))
            log(db, key, "Planner", "Retry with revised notes.")
            pipeline(db, key, run["goal"], field(p, "notes", 12000))
        if action == "decide":
            decision = field(p, "decision", 20)
            if decision not in ("Approved", "Rejected") or run["status"] != "Pending":
                raise Invalid("Only pending drafts accept a single review.")
            log(db, key, "Human", decision)
            db.execute("UPDATE runs SET status=? WHERE id=?", (decision, key))
        if action == "export":
            if run["status"] != "Approved":
                raise Invalid("Approve this revision before exporting.")
            log(db, key, "Reporter", "Approved text exported.")
            return {"text": run["draft"]}
    return {"run": rows(db, "SELECT * FROM runs WHERE id=?", (key,))[0],
            "trace": rows(db, "SELECT * FROM trace WHERE run=? ORDER BY id", (key,))}
