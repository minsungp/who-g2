"""Use disjoint synthetic accounts and a real pair of loopback HTTP listeners."""
from contextlib import ExitStack
import http.client
import json
from pathlib import Path
import secrets
import sys
import tempfile
import threading
import time
import unittest

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/"field"))
from recall import Desk,Receiver,checked_card
from records import extract,scope_list,search,read_record

ID="fd60b83e-0815-4377-af80-b29791186e91"
PAGES=[["이하나","지난 대화 2026. 12. 03","성수 전시에서 반지를 껴 봤어요."],["이하나","약속 금요일까지 사진 보내기"]]


def fixture(root):
    (root/"accounts.json").write_text(json.dumps({"current":1,"accounts":{"0":{},"1":{}}}))
    for scope in ("0","1"):
        folder=root/scope/"state/meetings"/ID
        folder.mkdir(parents=True)
        item=dict(id=ID,phase="complete",createdAt=1796288400000,
                  segments=[{"text":"raw-never-use"}],audio="irrelevant-audio-path",
                  participants=[{"name":"이지우","source":"typed"}] if scope=="0" else
                  [{"name":"이하나","source":"transcript","email":"hidden@example.org"}],
                  notes=dict(title="성수 디자인 전시" if scope=="1" else "다른 계정의 대화",
                    tldr="- 첫 양산은 3월로 정했어요.\n- 성수 전시에서 무광 티타늄 반지를 함께 껴 봤어요. 한 치수 작은 걸 원했어요.",
                    topics=[{"title":"금형과 일정","body":"전체 원문을 보내지 마세요."}],
                    decisions=["실버 색상으로 시제품 만들기"],
                    promises=[dict(who="나",what="금요일까지 착용 사진 보내기",beneficiary="이하나")]))
        (folder/"meeting.json").write_text(json.dumps(item))


class RecallTest(unittest.TestCase):
    def setUp(self):
        self.stack=ExitStack()
        self.addCleanup(self.stack.close)
        self.root=Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        fixture(self.root)
        self.log=self.root/"active.log"
        self.log.touch(mode=0o600)
        self.phone=self.stack.enter_context(Receiver("127.0.0.1",log=self.log))
        self.desk=self.stack.enter_context(Desk(self.phone,self.root))
        for srv in [self.phone,self.desk]:
            threading.Thread(target=srv.serve_forever,args=(.01,),daemon=True).start()
            self.stack.callback(srv.shutdown)
        self.sequence=0

    def fetch(self,srv,path,data=None,**extra):
        conn=http.client.HTTPConnection(*srv.server_address,timeout=2)
        try:
            headers={"Origin":"http://"+srv.authority,"Content-Type":"application/json","X-Who-Desk":"1"}|extra
            conn.request("GET" if data is None else "POST",srv.prefix+path,
                         body=None if data is None else json.dumps(data),headers=headers)
            res=conn.getresponse()
            self.assertEqual(res.getheader("Cache-Control"),"no-store")
            return res.status,res.read()
        finally:conn.close()

    def desk_call(self,path,data=None):
        code,body=self.fetch(self.desk,path,data or {})
        self.assertEqual(code,200)
        return json.loads(body)

    def poll(self,seen=0,mode=0,key="f"*32,expected=200):
        self.sequence+=1
        nonce=secrets.token_bytes(12)
        msg=f"{key}/{self.sequence}/{seen}/{mode}".encode()
        proof=(nonce+self.phone.box.encrypt(nonce,msg,b"poll")).hex()
        self.previous=proof
        status,raw=self.fetch(self.phone,"poll",**{"X-Recall":proof})
        self.assertEqual(status,expected)
        if status!=200:return
        self.assertNotIn("이하나".encode(),raw)
        data=json.loads(self.phone.box.decrypt(raw[:12],raw[12:],nonce))
        self.assertEqual(data["seq"],self.sequence)
        return data

    def test_isolated_sources_and_no_inferred_or_raw_output(self):
        self.assertEqual(scope_list(self.root),["1","0"])
        self.assertEqual(self.desk_call("scopes"),["1","0"])
        self.assertEqual(search(self.root,"1","다른 계정"),[])
        self.assertEqual(search(self.root,"../1","전시"),[])
        self.assertEqual(len(search(self.root,"1","이하나 티타늄")),1)
        result=self.desk_call("record",dict(scope="1",id=ID))
        self.assertEqual(result["people"],[])
        self.assertEqual(result["hints"],["이하나"])
        self.assertEqual(read_record(self.root,"0",ID)["people"],["이지우"])
        for private in ("raw-never-use","irrelevant-audio-path","hidden@example.org","전체 원문"):
            self.assertNotIn(private,json.dumps(result,ensure_ascii=False))
        self.assertIsNone(extract(dict(phase="complete",createdAt=1,notes={},segments=[{"text":"private"}])))
        self.assertIsNone(extract(dict(phase="recording",createdAt=1,notes={"tldr":"not ready"})))
        clean=extract(dict(phase="complete",createdAt=1,notes={"tldr":"test 010-1234-5678 see x@example.org or https://example.org"}))
        self.assertEqual(clean["topics"],["test see or"])

    def test_legacy_rosters_are_searchable_but_never_assumed_or_revived_after_removal(self):
        file=self.root/"1/state/meetings"/ID/"meeting.json"
        record=json.loads(file.read_text())
        record.pop("participants")
        record["notes"]={"tldr":"성수동에서 만났어요.","topics":[
            {"title":"참석자","body":"- 김가람\n나\n다른분@example.org"},
            {"title":"Participants","body":"Taylor Kim"},
            {"title":"Projects","body":"Poster"}]}
        file.write_text(json.dumps(record))
        row=read_record(self.root,"1",ID)
        self.assertEqual(row["hints"],["김가람","Taylor Kim"])
        self.assertEqual(row["people"],[])
        self.assertEqual(row["topics"],["성수동에서 만났어요."])
        self.assertEqual(len(search(self.root,"1","김가람")),1)
        record["participants"]=[]
        file.write_text(json.dumps(record))
        self.assertEqual(search(self.root,"1","김가람"),[])
        self.assertEqual(read_record(self.root,"1",ID)["hints"],[])

    def test_missing_moved_or_malformed_files_never_cross_scopes(self):
        path=self.root/"1/state/meetings"/ID/"meeting.json"
        self.assertIsNone(read_record(self.root,"1","../0"))
        path.write_text('{"id":"mismatch"}')
        self.assertIsNone(read_record(self.root,"1",ID))
        path.write_text('bad JSON')
        self.assertEqual(search(self.root,"1",""),[])
        path.rename(self.root/"moved")
        path.symlink_to(self.root/"0/state/meetings"/ID/"meeting.json")
        self.assertIsNone(read_record(self.root,"1",ID))
        self.poll()
        self.assertEqual(self.fetch(self.desk,"send",dict(id=ID,scope="1",pages=PAGES))[0],404)
        self.assertIsNone(self.phone.packet)

    def test_operator_and_data_are_not_served_over_wifi(self):
        for name in ("pair.png","desk.js","desk.css","demo.js","search","record","send","scopes",
                     "state","clear","begin","pulse","../records.py","accounts.json","../field/desk.html"):
            self.assertEqual(self.fetch(self.phone,name)[0],404,name)
        self.assertEqual(self.fetch(self.phone,"search",{})[0],405)
        self.assertEqual(self.fetch(self.desk,"search")[0],404)
        self.assertTrue(self.fetch(self.desk,"pair.png")[1].startswith(b"\x89PNG"))
        for headers in ({"Origin":"http://cross.invalid"},{"X-Who-Desk":""},{"Host":"elsewhere.invalid"},
                        {"Content-Type":"text/plain"}):
            self.assertEqual(self.fetch(self.desk,"scopes",{},**headers)[0],403)
        for token in ("","a"*59,"zz","a"*160):
            self.assertEqual(self.fetch(self.phone,"poll",**{"X-Recall":token})[0],403)
        self.assertIsNone(self.phone.session)

    def test_one_authenticated_receiver_replay_and_display_ack(self):
        self.assertEqual(self.desk_call("state"),"waiting")
        self.assertEqual(self.fetch(self.desk,"send",dict(pages=PAGES))[0],409)
        start=self.poll()
        self.assertIsNone(start["card"])
        self.assertEqual(self.fetch(self.phone,"poll",**{"X-Recall":self.previous})[0],403)
        self.poll(key="a"*32,expected=403)
        self.assertTrue(self.desk_call("send",dict(pages=PAGES,id=ID,scope="1")))
        self.assertEqual(self.desk_call("state"),"sending")
        reply=self.poll(start["rev"])
        self.assertEqual(json.loads(reply["card"])["pages"],PAGES)
        self.assertIsNone(self.poll(reply["rev"],1)["card"])
        self.assertEqual(self.desk_call("state"),"phone")
        self.poll(reply["rev"],2)
        self.assertEqual(self.desk_call("state"),"shown")
        self.assertIsNone(self.poll(reply["rev"],3)["card"])
        self.assertEqual(self.desk_call("state"),"ready")
        self.assertIsNone(self.phone.packet)

    def test_clearing_switching_expiry_disconnect_and_background(self):
        first=self.poll()
        self.phone.send(PAGES)
        self.assertTrue(self.desk_call("clear"))
        self.assertIsNone(self.poll(first["rev"])["card"])
        self.phone.send(PAGES)
        self.assertIsNone(self.poll(first["rev"],3)["card"])
        self.phone.send(PAGES)
        self.phone.expires=time.monotonic()-1
        self.assertIsNone(self.poll()["card"])
        self.assertIsNone(self.phone.packet)
        self.phone.send(PAGES)
        self.phone.connected=time.monotonic()-10
        self.assertEqual(self.desk_call("state"),"disconnected")
        self.assertIsNone(self.phone.packet)
        self.assertFalse(self.phone.send(PAGES))
        self.assertIsNone(self.poll()["card"])
        self.phone.deadline=time.monotonic()-1
        self.assertFalse(self.phone.send(PAGES))
        self.assertEqual(self.fetch(self.phone,"")[0],404)

    def test_only_intended_display_rows_and_unclaimed_taps(self):
        for bad in ([],None,[[1]],[["A"],["B"]],[["A\n"]],[["x"]*7],[["x"*121]]):
            with self.assertRaises(ValueError):checked_card(bad)
        self.poll()
        self.phone.send(PAGES)
        r=self.poll()["rev"]
        def press(action):
            with self.log.open("a") as out:
                out.write(time.strftime("%Y-%m-%dT%H:%M:%SZ ",time.gmtime())+action+"\n")
            return self.poll(r,1)["tap"]
        self.assertFalse(press("highlight relayed"))
        self.assertTrue(press("highlight phone not listening"))
        self.assertFalse(self.poll(r,1)["tap"])
        self.desk_call("clear")
        self.assertFalse(press("highlight phone not listening"))
