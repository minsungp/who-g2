"""Private operator on loopback. A separate G2 client can receive one approved card."""
from contextlib import ExitStack
from io import BytesIO
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
import threading
import time

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305

sys.path.insert(0, str(Path(__file__).resolve().parent))
from demo import LOG, Preview, Request, wifi_address
from records import ACCOUNTS, read_record, scope_list, search

BASE=Path(__file__).resolve().parents[1]


def static(path):
    return ("text/javascript" if path.suffix==".js" else "text/css" if path.suffix==".css" else "text/html",path.read_bytes())


def encode(value):
    return json.dumps(value,ensure_ascii=False,separators=(",",":")).encode()


def checked_card(pages):
    if not isinstance(pages,list) or not 1<=len(pages)<=2: raise ValueError
    for rows in pages:
        if not isinstance(rows,list) or not 1<=len(rows)<=6: raise ValueError
        if rows[0]!=pages[0][0]: raise ValueError
        for row in rows:
            if not isinstance(row,str) or not row.strip() or len(row)>120 or not row.isprintable():
                raise ValueError
    card=encode({"v":1,"pages":pages,"expires":int(time.time())+90})
    if len(card)>4096: raise ValueError
    return card


class Receiver(Preview):
    def __init__(self,host,base=BASE,log=LOG):
        super().__init__(host,log,base,handler=ReceiveRequest)
        for name in ("","receive.js"):
            self.files[name]=static(base/"field"/(name or "receive.html"))
        self.files.pop("demo.js")
        lib=base/"field/cipher"
        if not lib.is_dir():lib=base/"node_modules/@noble/ciphers"
        for name in ("chacha.js","_arx.js","_poly1305.js","utils.js"):
            self.files["cipher/"+name]=static(lib/name)
        self.key=secrets.token_bytes(32)
        self.box=ChaCha20Poly1305(self.key)
        self.connected=None
        self.last_request=0
        self.shown=0
        self.received=0
        self.last_seen=0
        self.deadline=time.monotonic()+1800
        self.reset()

    def qr(self):
        import qrcode
        buf=BytesIO()
        qrcode.make(self.url+"#"+self.key.hex(),box_size=7,border=4).save(buf,format="PNG")
        return buf.getvalue()

    def reset(self):
        self.revision+=1
        self.packet=None
        self.expires=0

    def service_actions(self):
        with self.lock:self.state()

    def state(self):
        now=time.monotonic()
        disconnected=self.connected is None or now-self.connected>4
        if self.packet and (disconnected or now>=self.expires or now>=self.deadline):self.reset()
        if now>=self.deadline:return "expired"
        if disconnected:return "waiting" if self.session is None else "disconnected"
        if not self.packet:return "ready"
        if self.shown==self.revision:return "shown"
        if self.received==self.revision:return "phone"
        return "sending"

    def send(self,pages):
        raw=checked_card(pages)
        with self.lock:
            if self.state() in ("expired","waiting","disconnected"):return False
            self.reset()
            self.packet=raw
            self.expires=time.monotonic()+90
            return True

    def poll(self,addr,proof):
        # The QR fragment never travels in the URL requested from the Mac.
        # The one client proves possession of it, with a fresh request per poll.
        if not re.fullmatch(r"(?:[a-f0-9]{2}){29,160}",proof): return None
        raw=bytes.fromhex(proof)
        try:
            decoded=self.box.decrypt(raw[:12],raw[12:],b"poll").decode("ascii")
        except (InvalidTag,UnicodeError): return None
        if not re.fullmatch(r"[a-f0-9]{32}/\d{1,14}/\d{1,14}/[0-3]",decoded):return None
        key,seq,seen,mode=decoded.split("/")
        with self.lock:
            if not int(seq) or time.monotonic()>=self.deadline:return None
            if self.session is None:self.session=(addr,key)
            if self.session!=(addr,key) or int(seq)<=self.last_request:return None
            self.last_request=int(seq)
            now=time.monotonic()
            self.state()
            self.connected=now
            if mode=="3" and self.packet:self.reset()
            if int(seen)==self.revision:
                if mode in ("1","2"):
                    self.received=int(seen)
                    if mode=="2":self.shown=int(seen)
            tap=False
            if now-self.last_seen>1.5:self.pulse.reset()
            self.last_seen=now
            pressed=self.pulse.read()
            if int(seen)==self.revision and self.packet:tap=pressed
            payload=encode(dict(seq=int(seq),rev=self.revision,tap=tap,
                card=self.packet.decode() if self.packet and int(seen)!=self.revision else None))
            nonce=secrets.token_bytes(12)
            return nonce+self.box.encrypt(nonce,payload,raw[:12])


class ReceiveRequest(Request):
    def do_GET(self):
        name=self.route()
        if name=="poll":
            body=self.server.poll(self.client_address[0],self.headers.get("X-Recall",""))
            if body is None:return self.reply(403)
            return self.reply(200,body,"application/octet-stream")
        if name not in self.server.files:return self.reply(404)
        mime,body=self.server.files[name]
        self.reply(200,body,mime)


class Desk(Preview):
    def __init__(self,receiver,root=ACCOUNTS,base=BASE,offline=False):
        super().__init__("127.0.0.1",LOG,base,handler=DeskRequest)
        self.receiver=receiver
        self.deadline=receiver.deadline
        self.root=root
        self.offline=offline
        self.files={k:self.files[k] for k in ("memory.js","who.css")}
        for name in ("","desk.css","desk.js","calendar.js","clues.js"):
            self.files[name]=static(base/"field"/(name or "desk.html"))
        if not offline:self.files["pair.png"]=("image/png",receiver.qr())


class DeskRequest(Request):
    def do_GET(self):
        name=self.route()
        if name not in self.server.files:return self.reply(404)
        mime,body=self.server.files[name]
        self.reply(200,body,mime)

    def do_POST(self):
        s=self.server
        name=self.route()
        if (name is None or self.headers.get("Origin")!="http://"+s.authority or
                self.headers.get("Content-Type")!="application/json" or
                self.headers.get("X-Who-Desk")!="1" or self.headers.get("Transfer-Encoding")):
            return self.reply(403)
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=8192:return self.reply(413)
            req=json.loads(self.rfile.read(size))
            if not isinstance(req,dict):return self.reply(400)
            if name=="scopes":value=scope_list(s.root)
            elif name=="search":value=search(s.root,req["scope"],req.get("q","")[:120])
            elif name=="record":
                value=read_record(s.root,req["scope"],req["id"])
                if value is None:return self.reply(404)
            elif name=="state":
                with s.receiver.lock:value="offline" if s.offline else s.receiver.state()
            elif name=="send":
                if "id" in req and read_record(s.root,req["scope"],req["id"]) is None:return self.reply(404)
                if s.offline or not s.receiver.send(req["pages"]):return self.reply(409)
                value=True
            elif name=="clear":
                with s.receiver.lock:s.receiver.reset()
                value=True
            else:return self.reply(404)
            self.reply(200,encode(value),"application/json")
        except (OSError,KeyError,ValueError,TypeError,AttributeError,RecursionError):
            self.reply(400)


def main():
    with ExitStack() as stack:
        try:
            host=wifi_address()
        except SystemExit:
            host="127.0.0.1"
        offline=host=="127.0.0.1"
        phone=stack.enter_context(Receiver(host))
        desk=stack.enter_context(Desk(phone,offline=offline))
        if not offline:
            threading.Thread(target=phone.serve_forever,daemon=True).start()
            stack.callback(phone.shutdown)
        print("맥 미리보기 전용" if offline else "맥에서 대화를 고른 뒤 Even Hub로 QR을 스캔하세요.")
        print("개인 Wi-Fi에서만 사용하세요. 30분 뒤 종료합니다. 지금 끝내려면 Ctrl+C를 누르세요.")
        subprocess.run(["/usr/bin/open",desk.url],check=True)
        desk.timeout=.5
        try:
            while time.monotonic()<desk.deadline:desk.handle_request()
        except KeyboardInterrupt:pass
        print("\n연결을 닫았습니다.")


if __name__=="__main__":main()
