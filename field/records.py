"""Read a single local Arca account. Only the Mac can search or inspect these notes."""
from datetime import datetime
import json
from pathlib import Path
import re
import unicodedata

ACCOUNTS = Path.home()/".arca/u"
ID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
CONTACT = re.compile(r"\S+@\S+\.\S+|https?://\S+|\+?\d(?:[ ().-]*\d){8,}", re.I)
GENERIC = re.compile(r"(?:me|myself|you|unknown|speaker\s*\d*|other|participant[s]?|나|본인|상대방|미상|참석자|화자\s*\d*)", re.I)


def clean(text):
    if not isinstance(text, str):
        return ""
    text = " ".join(text.split())
    text = "".join(c for c in unicodedata.normalize("NFC",text) if not unicodedata.category(c).startswith("C"))
    text = CONTACT.sub("", text)
    text = re.sub(r"(?m)^\s*(?:#+|[-*•])\s+|\*\*|__", "", text)
    return " ".join(text.split())[:1000]


def names(values):
    return list(dict.fromkeys(x for item in values if (x := clean(item)) and
                              len(x) <= 50 and not GENERIC.fullmatch(x)))


def scope_list(root):
    try:
        data = json.loads((root/"accounts.json").read_text())
        scopes=[]
        for s in data["accounts"]:
            if not re.fullmatch(r"[0-9]{1,8}",s):continue
            meetings=root/s/"state/meetings"
            if meetings.is_dir() and meetings.resolve()==root.resolve()/s/"state/meetings":
                scopes.append(s)
        return sorted(scopes, key=lambda s: (s != str(data["current"]), s))
    except (OSError, KeyError, ValueError, TypeError):
        return []


def extract(meeting):
    notes = meeting.get("notes")
    if meeting.get("phase") != "complete" or not isinstance(notes, dict):
        return None
    date = datetime.fromtimestamp(meeting["createdAt"]/1000)
    title = clean(notes.get("title"))
    summary = notes.get("tldr") or ""
    topics, legacy = [], []
    for item in notes.get("topics") or []:
        if not isinstance(item,dict):continue
        heading=clean(item.get("title"))
        if heading in ("참석자","Participants"):
            # An explicit empty roster overrides the imported one, as in meeting_row().
            if meeting.get("participants") is None and isinstance(item.get("body"),str):
                legacy.extend(item["body"].splitlines())
        elif heading not in ("프로젝트","Projects"):
            topics.append(heading)
    # Never use the raw transcript or an extracted speaker guess as a fallback.
    statements = [clean(s) for s in re.split(r"\n+|(?<=[.!?。])\s+", summary)
                  if not s.lstrip().startswith("#")]
    discussion = list(dict.fromkeys(s for s in statements + topics if s and len(s)>1))
    if not discussion:
        return None
    participants = names(p.get("name") for p in meeting.get("participants") or []
                         if isinstance(p, dict) and (p.get("confirmed") is True or p.get("source")=="typed"))
    decisions = [v for x in (notes.get("decisions") or []) if (v := clean(x))]
    pending = [p for p in (notes.get("promises") or []) if isinstance(p, dict) and clean(p.get("what"))]
    hints = names(legacy + [p.get("name") for p in meeting.get("participants") or [] if isinstance(p,dict)] +
                  [p.get(k) for p in pending for k in ("who","beneficiary")])
    promises = []
    for p in pending:
        who = clean(p.get("who"))
        due = clean(p.get("due"))
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", due):
            due = ""
        promises.append(" / ".join(filter(None, [who, due, clean(p["what"])])))
    return dict(date=date.strftime("%Y. %m. %d"),time=date.strftime("%H:%M"),
                title=title or discussion[0], people=participants,hints=hints,
                topics=discussion, decisions=decisions, promises=promises)


def read_record(root,scope,ident):
    if not isinstance(ident,str) or not ID.fullmatch(ident) or scope not in scope_list(root):
        return None
    path=root/scope/"state/meetings"/ident/"meeting.json"
    try:
        if path.resolve()!=root.resolve()/path.relative_to(root) or path.stat().st_size>16*1024*1024:
            return None
        value=json.loads(path.read_text())
        if value.get("id")!=ident:
            return None
        return extract(value)
    except (OSError, ValueError, OverflowError, AttributeError, KeyError, TypeError, RecursionError):
        return None


def search(root,scope,query):
    if scope not in scope_list(root):
        return []
    words=unicodedata.normalize("NFC",query).casefold().split()
    found=[]
    for path in (root/scope/"state/meetings").glob("*/meeting.json"):
        ident=path.parent.name
        row=read_record(root,scope,ident)
        if not row: continue
        body=" ".join([row["title"],row["date"],*row["topics"],*row["hints"],
                       *row["decisions"],*row["promises"]]).casefold()
        if all(word in body for word in words):
            found.append({k:row[k] for k in ("title","date","time","people")} | {"id":ident})
    found.sort(key=lambda row:(row["date"],row["time"]),reverse=True)
    return found[:40]
