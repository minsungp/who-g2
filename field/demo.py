"""Temporary, single-client LAN preview. Only the fictional demo and a one-bit pulse leave the Mac."""
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import tempfile
import threading
import time

PRIVATE = [IPv4Network(block) for block in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16")]
TAP = re.compile(rb"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) highlight phone not listening")
LOG = Path.home() / "Library/Application Support/ArcaRingHost/active.log"


def wifi_address():
    for interface in ("en0","en1"):
        result = subprocess.run(["/usr/sbin/ipconfig","getifaddr",interface],capture_output=True,text=True)
        addr = result.stdout.strip()
        if result.returncode == 0 and any(IPv4Address(addr) in net for net in PRIVATE):
            return addr
    raise SystemExit("맥과 아이폰을 같은 개인 Wi-Fi에 연결한 뒤 다시 열어 주세요.")


class Tap:
    """Skip all history on arm, resume, rotation, truncation or loss of the host log."""
    def __init__(self,path):
        self.path=path
        self.reset()

    def reset(self):
        self.identity=None
        self.offset=0
        self.partial=b""
        self.last=-10.0

    def read(self):
        try:
            mode = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
            with os.fdopen(os.open(self.path,mode),"rb",buffering=0) as stream:
                info=os.fstat(stream.fileno())
                if (not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid()
                        or info.st_mode & 0o077 or info.st_nlink!=1):
                    self.reset()
                    return False
                identity=(info.st_dev,info.st_ino)
                if identity!=self.identity or not 0 <= info.st_size-self.offset <= 8192:
                    self.identity=identity
                    self.offset=info.st_size
                    self.partial=b""
                    return False
                stream.seek(self.offset)
                block=stream.read(info.st_size-self.offset)
                self.offset+=len(block)
        except OSError:
            self.reset()
            return False
        lines=(self.partial+block).split(b"\n")
        self.partial=lines.pop()[-256:]
        for line in reversed(lines):
            match=TAP.fullmatch(line)
            if not match: continue
            try:
                stamp=datetime.strptime(match[1].decode(),"%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            except ValueError:
                continue
            now=time.monotonic()
            if -.1 <= time.time()-stamp.timestamp() <= 2 and now-self.last >= .42:
                self.last=now
                return True
        return False


class Preview(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,host,log,base,poll_seconds=5,handler=None):
        if host!="127.0.0.1" and not any(IPv4Address(host) in net for net in PRIVATE):
            raise ValueError("Use a private Wi-Fi address")
        field=base/"field"
        built=base/"dist"
        code=built if built.is_dir() else base/"src"
        sdk=built/"sdk.js" if built.is_dir() else base/"node_modules/@evenrealities/even_hub_sdk/dist/index.js"
        self.files={
            "":("text/html",(field/"demo.html").read_bytes()),
            "demo.js":("text/javascript",(field/"demo.js").read_bytes()),
            "memory.js":("text/javascript",(code/"memory.js").read_bytes()),
            "who.css":("text/css",(code/"who.css").read_bytes()),
            "sdk.js":("text/javascript",sdk.read_bytes()),
        }
        self.prefix="/"+secrets.token_urlsafe(24)+"/"
        self.pulse=Tap(log)
        self.delay=poll_seconds
        self.deadline=time.monotonic()+1800
        self.session=None
        self.revision=0
        self.polling=False
        self.active_until=0
        self.lock=threading.Lock()
        self.slots=threading.BoundedSemaphore(10)
        super().__init__((host,0),handler or Request)
        self.authority="%s:%s"%self.server_address
        self.url="http://"+self.authority+self.prefix

    def process_request(self,request,address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        request.settimeout(8)
        try: super().process_request(request,address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self,request,address):
        try: super().process_request_thread(request,address)
        finally: self.slots.release()

    def wait(self,addr,key,begin=False):
        if not re.fullmatch(r"[0-9a-f]{32}",key): return 403
        with self.lock:
            if self.session is None: self.session=(addr,key)
            if self.session!=(addr,key): return 403
            now=time.monotonic()
            if begin:
                # Invalidate even a still-running request from this tab. No taps while paused.
                self.revision+=1
                self.polling=False
                self.pulse.reset()
                self.pulse.read()
                self.active_until=now+1.2
                return 204
            if self.polling: return 409
            self.polling=True
            revision=self.revision
            if now>self.active_until: self.pulse.reset()
        try:
            deadline=min(self.deadline,now+self.delay)
            while time.monotonic()<deadline:
                with self.lock:
                    if revision!=self.revision: return 204
                    if self.pulse.read(): return 200
                time.sleep(.07)
            return 204
        finally:
            with self.lock:
                if revision==self.revision:
                    self.active_until=time.monotonic()+1.2
                    self.polling=False


class Request(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,body=b"",mime="text/plain"):
        self.send_response(status)
        self.send_header("Cache-Control","no-store")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cross-Origin-Resource-Policy","same-origin")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Permissions-Policy","camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy","default-src 'none'; connect-src 'self' ipc://localhost; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header("Content-Type",mime+("; charset=utf-8" if mime.startswith("text/") else ""))
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        if body: self.wfile.write(body)

    def route(self):
        s=self.server
        if (self.headers.get("Host")!=s.authority or not self.path.startswith(s.prefix)
                or self.headers.get("Origin","http://"+s.authority)!="http://"+s.authority
                or time.monotonic()>=s.deadline):
            return None
        return self.path[len(s.prefix):]

    def do_GET(self):
        s=self.server
        name=self.route()
        if name in ("begin","pulse"):
            code=s.wait(self.client_address[0],self.headers.get("X-Who-Session",""),begin=name=="begin")
            return self.reply(code,b"1" if code==200 else b"")
        if name not in s.files: return self.reply(404)
        mime,body=s.files[name]
        return self.reply(200,body,mime)

    def do_POST(self): self.reply(405)


def main():
    import qrcode
    root=Path(__file__).resolve().parents[1]
    with Preview(wifi_address(),LOG,root) as server, tempfile.TemporaryDirectory(prefix="Who-") as temp:
        image=Path(temp)/"Who.png"
        qrcode.make(server.url,box_size=12,border=5).save(image)
        print("Even Hub에서 Scan QR을 누르고 QR 코드를 비춰 주세요.")
        print("개인 Wi-Fi 전용 · 가상 명함만 표시 · 30분 뒤 종료 · 바로 끝내려면 Ctrl+C")
        print("반지는 맥과 연결하고 Connect에서 녹음이나 대기 모드를 켜지 마세요.")
        subprocess.run(["/usr/bin/open","-a","Preview",str(image)],check=True)
        server.timeout=.5
        try:
            while time.monotonic()<server.deadline: server.handle_request()
        except KeyboardInterrupt: pass
        print("\n시연을 끝냈습니다.")


if __name__=="__main__": main()
