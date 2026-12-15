"""Only fictional records are available in the local G2 preview."""
import http.client
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'field'))
import demo


def append(file,action,age=0):
    with file.open('a') as log:
        log.write(time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime(time.time()-age))+" "+action+"\n")


class FieldTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.path = root / "active.log"
        self.path.touch(mode=0o600)
        self.server = demo.Preview("127.0.0.1",self.path,BASE,poll_seconds=.35)
        self.addCleanup(self.server.server_close)
        worker = threading.Thread(target=self.server.serve_forever,kwargs={"poll_interval":.025},daemon=True)
        worker.start()
        self.addCleanup(self.server.shutdown)

    def fetch(self,name="",client=None,method="GET",host=None):
        conn = http.client.HTTPConnection(*self.server.server_address,timeout=2)
        try:
            headers = {"X-Who-Session":client} if client else {}
            if host: headers["Host"]=host
            conn.request(method, name if name.startswith("/") else self.server.prefix+name,headers=headers)
            response=conn.getresponse()
            self.assertEqual(response.getheader("Cache-Control"),"no-store")
            return response.status,response.read()
        finally: conn.close()

    def test_never_serves_contacts_tokens_logs_build_state_or_private_entry(self):
        for target in ("/","/index.html","..","../field/demo.py","%2e%2e/","active.log",
                       "app.json","who.js","index.html",".env","qr","messages.json","?input=bad","card"):
            self.assertEqual(self.fetch(target)[0],404,target)
        self.assertEqual(self.fetch(method='POST')[0],405)
        self.assertEqual(self.fetch(host='elsewhere.invalid')[0],404)
        code,html=self.fetch()
        self.assertEqual(code,200)
        self.assertNotIn(b'<input',html)
        self.assertNotIn(b'<textarea',html)
        self.assertIn(b'demo.js',html)
        for script in ["demo.js","memory.js","who.css","sdk.js"]:
            self.assertEqual(self.fetch(script)[0],200)
        self.assertEqual(self.fetch("pulse")[0],403)

    def test_only_one_armed_client_receives_one_fresh_unclaimed_tap(self):
        client="a"*32
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client),(204,b""))
        self.assertEqual(self.fetch("pulse","b"*32)[0],403)
        for action in ("talk phone not listening","highlight relayed","meeting relayed",
                       "release phone not listening","highlight phone not listening extra"):
            append(self.path,action)
        append(self.path,"highlight phone not listening",age=12)
        self.assertEqual(self.fetch("pulse",client),(204,b""))
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client),(200,b"1"))
        self.assertEqual(self.fetch("pulse",client),(204,b""))

    def test_no_replay_after_rotation_or_insecure_file(self):
        client="f"*32
        self.assertEqual(self.fetch("pulse",client)[0],204)
        other = self.path.with_suffix(".old")
        self.path.rename(other)
        self.path.symlink_to(other)
        append(other,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client)[0],204)
        self.path.unlink()
        self.path.touch(mode=0o600)
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client)[0],204)
        self.path.chmod(0o666)
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client)[0],204)

    def test_no_public_bind_or_tunnel(self):
        for host in ("0.0.0.0","100.64.1.2","172.32.0.1","1.1.1.1","::","localhost","169.254.1.2"):
            with self.assertRaises(ValueError):
                demo.Preview(host,self.path,BASE)

    def test_stopping_or_rearming_drops_during_pause_and_does_not_fight_the_previous_poll(self):
        client="4"*32
        self.assertEqual(self.fetch("begin",client),(204,b""))
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client),(200,b"1"))
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("begin",client),(204,b""))
        self.assertEqual(self.fetch("pulse",client),(204,b""))
        self.assertEqual(self.fetch("begin","c"*32)[0],403)
        self.assertEqual(self.fetch("begin")[0],403)
        results=[]
        worker=threading.Thread(target=lambda:results.append(self.fetch("pulse",client)))
        worker.start()
        time.sleep(.09)
        self.assertEqual(self.fetch("begin",client),(204,b""))
        worker.join(timeout=1.0)
        self.assertEqual(results,[(204,b"")])
        append(self.path,"highlight phone not listening")
        self.assertEqual(self.fetch("pulse",client),(200,b"1"))
