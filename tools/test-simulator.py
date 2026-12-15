"""Black-box check of the released receiver against the official Linux G2 SDK and renderer."""
import io, json, os, socket, subprocess, sys, tempfile, threading, time, urllib.request
from contextlib import ExitStack
from pathlib import Path
from PIL import Image

sys.path.insert(0,'field')
from recall import Receiver
out=Path(os.environ.get('EVIDENCE','artifacts/simulator'))
out.mkdir(exist_ok=True,parents=True)
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port=sock.getsockname()[1]

def api(path,data=None):
    req=urllib.request.Request(f'http://127.0.0.1:{port}/api/'+path,
        data=json.dumps(data).encode() if data else None,headers={'Content-Type':'application/json'})
    return urllib.request.urlopen(req,timeout=6).read()

def wait_for(condition,desc,seconds=12):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        assert proc.poll() is None,proc.returncode
        try:
            if condition():return
        except (OSError,ValueError):pass
        time.sleep(.1)
    raise RuntimeError(desc+' / '+phone.state())

def ready():
    return any('[Who] ready' in line['message'] for line in json.loads(api('console'))['entries'])

def frame(name):
    raw=api('screenshot/glasses')
    img=Image.open(io.BytesIO(raw))
    assert img.size==(576,288) and img.mode=='RGBA'
    (out/(name+'-raw.png')).write_bytes(raw)
    canvas=Image.new('RGBA',img.size,(0,0,0,255))
    canvas.alpha_composite(img)
    canvas=canvas.convert('RGB')
    canvas.save(out/(name+'.png'))
    bounds=canvas.getbbox()
    print(name,bounds,flush=True)
    assert bounds and bounds[0]>0 and bounds[1]>0 and bounds[2]<576 and bounds[3]<288
    return canvas.tobytes()

def button(action='click'):
    api('input',{'action':action})
    time.sleep(.7)

def inject(text):
    with log.open('a') as f:f.write(time.strftime('%Y-%m-%dT%H:%M:%SZ ',time.gmtime())+text+'\n')
    time.sleep(.8)

def run():
    wait_for(ready,'No SDK reply',25)
    wait_for(lambda:phone.state()=='ready','No private link')
    time.sleep(.8)
    start=frame('01-ready')
    seen={start}
    for i,pages in enumerate(json.loads(Path('fixtures/clues.json').read_text()),1):
        assert phone.send(pages)
        wait_for(lambda:phone.state()=='shown','No clue acknowledgement')
        time.sleep(.5)
        pic=frame(f'clue-{i}')
        assert pic not in seen
        seen.add(pic)
    inject('highlight phone not listening')
    assert frame('clue-tap') not in seen
    with phone.lock:phone.reset()
    time.sleep(.8)
    for i,pages in enumerate(json.loads(Path('fixtures/reunion.json').read_text()),1):
        assert phone.send(pages)
        wait_for(lambda:phone.state()=='shown','Missing reunion acknowledgement')
        time.sleep(.5)
        pic=frame(f'reunion-{i}')
        assert pic not in seen
        seen.add(pic)
    inject('highlight phone not listening')
    assert frame('reunion-tap')== (Image.open(out/'clue-tap.png').convert('RGB').tobytes())
    with phone.lock:phone.reset()
    time.sleep(.8)
    for i,pages in enumerate(json.loads(Path('fixtures/social.json').read_text()),1):
        assert phone.send(pages)
        wait_for(lambda:phone.state()=='shown','Missing profile acknowledgement')
        time.sleep(.5)
        pic=frame(f'social-{i}')
        assert pic not in seen
        seen.add(pic)
    inject('highlight phone not listening')
    assert frame('social-tap') not in seen
    with phone.lock:phone.reset()
    time.sleep(.8)
    card=json.loads(Path('fixtures/encounter.json').read_text())['pages']
    assert '예시' in card[0][0]
    assert phone.send(card)
    wait_for(lambda:phone.state()=='shown','Missing G2 acknowledgement')
    time.sleep(.5)
    first=frame('02-conversation')
    assert first!=start
    (out/'phone.png').write_bytes(api('screenshot/webview'))
    button()
    second=frame('03-commitment')
    assert second not in (first,start)
    (out/'phone-detail.png').write_bytes(api('screenshot/webview'))
    button()
    hidden=frame('04-hide')
    assert hidden not in (first,second,start)
    button()
    assert frame('05-recall')==first
    inject('highlight relayed')
    assert frame('06-no-steal')==first
    inject('highlight phone not listening')
    assert frame('07-ring')==second
    button('long_press')
    button('long_press_release')
    wait_for(lambda:phone.packet is None,'Hold did not forget')
    assert frame('08-forgot')==start
    button()
    assert frame('09-no-sample')==start
    assert phone.send([['윤서 / 예시','지난 대화 2026. 12. 08','전시회에 쓸 포스터를 골랐어요.']])
    wait_for(lambda:phone.state()=='shown','New person')
    time.sleep(.5)
    new=frame('10-switch')
    assert new not in (start,first,second,hidden)
    time.sleep(12.3)
    assert frame('11-timeout')==hidden
    button()
    assert frame('12-recall-new')==new
    with phone.lock:phone.reset()
    time.sleep(.85)
    assert frame('13-cleared-from-Mac')==start
    assert phone.send(card)
    wait_for(lambda:phone.state()=='shown','Repeat')
    time.sleep(.45)
    assert frame('14-repeat')==first
    with phone.lock:phone.expires=time.monotonic()-.2
    time.sleep(.9)
    assert frame('15-expired')==start
    button()
    assert frame('16-no-replay')==start
    logs=[o['message'] for o in json.loads(api('console'))['entries']]
    assert not any(any(token in msg for token in ['[uncaught]','[unhandledrejection]','이하나','윤서','티타늄','착용 사진']) for msg in logs)
    print('PASS G2 receiver, encrypted operator card, SDK ack, conversation, commitment, hide, recall, synthetic SR116 log, forget, replacement, 12s auto-hide, Mac clear, forced lease expiry, no replay or console disclosure',flush=True)

with ExitStack() as stack:
    directory=Path(stack.enter_context(tempfile.TemporaryDirectory()))
    log=directory/'active.log';log.touch(mode=0o600)
    phone=stack.enter_context(Receiver('127.0.0.1',base=Path.cwd(),log=log))
    threading.Thread(target=phone.serve_forever,daemon=True).start()
    stack.callback(phone.shutdown)
    target=phone.url+'#'+phone.key.hex()
    with (directory/'runtime.txt').open('w') as runtime:
        proc=subprocess.Popen([os.environ['SIM_BINARY'],target,'--no-aid','--no-glow','--automation-port',str(port)],
             env=dict(os.environ,RUST_LOG='evenhub_simulator=warn',LANGUAGE='ko'),stdout=runtime,stderr=runtime)
        try:run()
        except Exception:
            try:
                (out/'error-phone.png').write_bytes(api('screenshot/webview'))
                logs=[o['message'].replace(target,'[url]').replace(phone.key.hex(),'[key]')[:240] for o in json.loads(api('console'))['entries'][-10:]]
                print('Synthetic logs',logs)
            except Exception:pass
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:proc.wait(timeout=4)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
