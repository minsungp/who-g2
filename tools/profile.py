"""Replay a fictional, opt-in share offline. The model selects evidence, never invents facts."""
from pathlib import Path
import time,json,sys
data=json.loads(Path(sys.argv[1]).read_text())
if data.get('consent') is not True or data.get('fictional') is not True:raise SystemExit('Opt-in demo only')
from mlx_lm import load,generate
from mlx_lm.sample_utils import make_sampler
model,tok=load(str(next((Path.home()/'.cache/huggingface/hub/models--mlx-community--Qwen3-4B-Instruct-2507-4bit/snapshots').glob('*'))))
prompt='Which post offers a specific open question for a fellow ring designer? Return ONLY its 1-based number. No explanation.\n'+'\n'.join(f'{i}. {p}' for i,p in enumerate(data['posts'],1))
q=tok.apply_chat_template([{'role':'user','content':prompt}],tokenize=False,add_generation_prompt=True)
start=time.perf_counter()
out=generate(model,tok,prompt=q,max_tokens=4,sampler=make_sampler(temp=0),verbose=False).strip()
print('Selection',repr(out),'seconds including first inference',round(time.perf_counter()-start,3))
if out not in ['1','2','3']:raise SystemExit('No grounded match')
print(data['posts'][int(out)-1])
