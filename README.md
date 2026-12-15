# Watson · Everyone leaves clues. Watson connects them.

[Watch the 52-second film](https://youtu.be/9zcYxZ-TFEo) · [Try the follow demo](https://minsungp.github.io/who-g2/)

Two strangers shake hands. When Hana follows you on X, which of three posts gives you a question worth asking? The local agent selected the post about twelve finishes. “Which one won?”

The new film uses generated photographs and synthetic narration. NFC and the X follow are staged. The browser replays the result. On Apple Silicon with mlx-lm and cached Qwen3-4B-Instruct-2507-4bit, run `python tools/profile.py fixtures/share.json` to reproduce the local selection. The selected post informed the scripted question. The separate [simulator replay](tools/test-simulator.py) sends [prepared cards](fixtures/social.json) and captures the G2 output. No live X ingestion, identity detection, or hardware pairing is claimed.

## Recall · companion demo (legacy Who release)
**Remember the promise.** A conversation companion for Even G2 by Intelligence · Ralphthon Physical T3 · Minsung Park.

[Try the interactive story](https://minsungp.github.io/who-g2/recall.html) · [Download the prototype](https://github.com/minsungp/who-g2/releases/latest) · [Simulator evidence](evidence/)

“We met at the design fair in Seoul. Last Friday?” Two people fit. “You let me try on that titanium ring.” Now a name comes to mind. Confirm Hana. What did you promise? Tap once. **Send silver ring photos by Friday.**

| Shared venue | Candidate | One tap |
|---|---|---|
| ![Venue](evidence/reunion-1.png) | ![Match](evidence/reunion-3.png) | ![Promise](evidence/reunion-tap.png) |

These are captures from the official Even Hub simulator with fictional data. The earlier reunion demo uses original 3D animation and a simulated ring event.

## Try it
1. Open the web story. Press 대화 시작, advance line by line, then press 반지 탭하기. Set a date to download a private calendar file. The preview uses the same local clue rules and session state as the prototype. The reunion matches phrases against two fictional notes. Confirm the candidate before the tap. It does not pair with glasses.
2. Try 직접 대화 입력하기. Paste one speaker’s introduction, one sentence per line. For example, “I'm Hana.” then “I design jewelry at Forma.” or “저는 민지예요.” then “성수에서 만났어요.” Add a confirmed promise separately. A few Korean and English patterns produce suggestions. They can miss or misread statements. Review each one.
3. For glasses, the standalone Who.ehpk offers a sample, manual entry, and temporary card import. The optional Mac desk adds caption review, local Arca notes, a paired receiver, and calendar export. These are separate entry points. No account is needed for the fictional story.

## Run from source
Node 22.13+ and Python 3.10+. For the standalone pack use the Even Hub CLI in the lockfile.

~~~sh
npm ci --ignore-scripts
npm run check
npm run pack:even
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -B -m unittest discover -s tests -p 'test_*.py'
.venv/bin/python -I -B field/recall.py
~~~

The build emits ArcaMemory.ehpk, distributed as Who.ehpk. To open only the static experience, serve the repository root locally with Python's http.server bound to 127.0.0.1. The Mac companion requires macOS. Recall.command and Who.command assume Homebrew Python with dependencies installed. The virtual environment commands above avoid that assumption.

### At the Mac
- Choose 첫 만남 to add sample lines or paste a single introduction. Review extracted facts, move them to the editor, and add a confirmed commitment. Alternatively select 예시 보기 or search an existing local Arca account. Personal notes stay on the Mac until you choose which lines to share. Never show the pairing QR to other people.
- On trusted private Wi-Fi, open G2 연결 and scan the code with Even Hub. Review and send. Watch the Mac status for the display acknowledgement. A tap advances to the promise, then hides the card. Tap again to recall. A sent card hides after 12 seconds and expires after 90 seconds. The QR session lasts up to 30 minutes. Stop it with Ctrl+C.
- The desk is loopback-only. The LAN receiver accepts one paired client. Approved cards use ChaCha20-Poly1305. The web client itself loads over HTTP, so an active network attacker could tamper with it. Use a trusted network. The optional ArcaRingHost adapter reads fresh unclaimed tap events from a local host log. It does not implement a Bluetooth driver. Who.command runs the fictional example only.
- There is no face recognition, microphone capture, automatic identification, social lookup, outbound messaging or automatic calendar invite. Typed text and previously saved notes are the inputs. Keep personal records out of public demos.

## Verification
25 Node tests, 12 Python tests. Chrome checks covered first introductions, clearing, account isolation, a second client, the paired phone, a saved calendar file, and small screens. Official Linux arm64 Even Hub simulator 0.9.5 with SDK 0.0.16 rendered four progressively populated screens, then the promise after an injected ring-host log event. See [the replay](tools/test-simulator.py) and [its reunion input](fixtures/reunion.json).

~~~sh
SIM_BINARY=/path/to/evenhub-simulator .venv/bin/python -B tools/test-simulator.py
~~~

Run the replay from the built checkout with a graphical session or Xvfb. It starts and terminates its own simulator. No physical G2 or SR116 was verified. The SDK shutdown request ran, but its system confirmation dialog was not seen in the simulator.

This prototype builds on prior Arca meeting-note and ring work. The first-meeting story, progressive clues, reviewed follow-up and interactive web experience are part of Who. The phone SDK and cryptography libraries retain their upstream licenses.
