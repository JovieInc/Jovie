import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

const [manifestPath, outPath = 'review.html'] = process.argv.slice(2);
if (!manifestPath) {
  console.error('usage: node build-review.mjs <manifest.json> [out.html]');
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const base = dirname(resolve(manifestPath));
const mime = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const inline = p => {
  if (/^(https?:|data:)/.test(p)) return p;
  const abs = resolve(base, p);
  return `data:${mime[extname(abs).toLowerCase()] ?? 'image/png'};base64,${readFileSync(abs).toString('base64')}`;
};
const shots = manifest.shots.map(s => ({ id: s.id, src: inline(s.image) }));
const runId = manifest.runId ?? 'gate-run';
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Would you run this as an ad?</title><style>
*{box-sizing:border-box;margin:0}html,body{height:100%;background:#0a0a0b;color:#f4f4f5;font:15px/1.4 ui-sans-serif,system-ui,-apple-system,sans-serif}
main{height:100dvh;display:grid;grid-template-rows:auto 1fr auto}
header{display:flex;justify-content:space-between;align-items:center;padding:12px 20px;color:#a1a1aa;font-variant-numeric:tabular-nums}
.stage{min-height:0;display:flex;align-items:center;justify-content:center;padding:0 20px}
.stage img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px}
footer{display:flex;gap:12px;justify-content:center;padding:16px 20px 24px}
button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:14px 36px;cursor:pointer;transition:transform .12s ease,opacity .12s ease}
button:active{transform:scale(.97)}button:focus-visible{outline:2px solid #a78bfa;outline-offset:3px}
.pass{background:#27272a;color:#f4f4f5}.keep{background:#f4f4f5;color:#0a0a0b}.ghost{background:transparent;color:#a1a1aa;padding:14px 16px}
kbd{opacity:.55;font-weight:400;margin-left:8px;font-size:13px}
.done{display:none;height:100dvh;flex-direction:column;align-items:center;justify-content:center;gap:16px;text-align:center;padding:24px}
.done strong{font-size:44px;font-variant-numeric:tabular-nums}
textarea{width:min(560px,100%);height:72px;background:#18181b;color:#f4f4f5;border:1px solid #27272a;border-radius:8px;padding:10px;font:13px ui-monospace,monospace}
</style></head><body>
<main id="review"><header><span id="pos"></span><span>Would you run this as an ad?</span></header>
<div class="stage"><img id="img" alt="Kit shot under review"></div>
<footer><button class="ghost" id="back" aria-label="Previous shot">Back</button><button class="pass" id="pass">Pass<kbd>P</kbd></button><button class="keep" id="keep">Keep<kbd>K</kbd></button></footer></main>
<section class="done" id="done"><strong id="score"></strong><span id="verdict"></span><textarea id="out" readonly aria-label="Decisions"></textarea><div><button class="keep" id="copy">Copy decisions</button> <button class="ghost" id="redo">Review again</button></div></section>
<script>
const shots=${JSON.stringify(shots)};const runId=${JSON.stringify(runId)};const bar=${Number(manifest.bar ?? 0.8)};
const key='kit-review:'+runId;let d=JSON.parse(localStorage.getItem(key)||'{}');let i=shots.findIndex(s=>!(s.id in d));if(i<0)i=shots.length;
const $=id=>document.getElementById(id);
function show(){if(i>=shots.length)return finish();$('review').style.display='grid';$('done').style.display='none';
$('img').src=shots[i].src;$('pos').textContent=(i+1)+' / '+shots.length;if(shots[i+1]){new Image().src=shots[i+1].src}}
function decide(v){d[shots[i].id]=v;localStorage.setItem(key,JSON.stringify(d));i++;show()}
function finish(){$('review').style.display='none';$('done').style.display='flex';const k=shots.filter(s=>d[s.id]==='keep');
const rate=k.length/shots.length;$('score').textContent=k.length+' / '+shots.length+' kept';
$('verdict').textContent=rate>=bar?'Gate passed ('+Math.round(rate*100)+'% vs '+Math.round(bar*100)+'% bar)':'Below the '+Math.round(bar*100)+'% bar ('+Math.round(rate*100)+'%)';
$('out').value=JSON.stringify({runId,keep:k.map(s=>s.id),pass:shots.filter(s=>d[s.id]==='pass').map(s=>s.id)})}
$('keep').onclick=()=>decide('keep');$('pass').onclick=()=>decide('pass');
$('back').onclick=()=>{if(i>0){i--;show()}};$('redo').onclick=()=>{d={};localStorage.removeItem(key);i=0;show()};
$('copy').onclick=()=>{navigator.clipboard.writeText($('out').value);$('copy').textContent='Copied'};
addEventListener('keydown',e=>{if(i>=shots.length)return;if(e.key==='k'||e.key==='ArrowRight')decide('keep');else if(e.key==='p'||e.key==='ArrowLeft')decide('pass')});
show();
</script></body></html>`;
writeFileSync(outPath, html);
console.log(`wrote ${outPath} with ${shots.length} shots`);
