import { DESIGN_TOKENS as t } from '@/lib/design/generated/design-tokens';
import { escapeHtml } from '@/lib/email/utils';

const css = `
*{box-sizing:border-box}
:root{
  --ink:${t.brand.ink};
  --foreground:${t.gray[2]};
  --hover:${t.gray[5]};
  --muted:${t.gray[8]};
  --stroke:${t.gray[10]};
  --surface:${t.gray[12]};
  --focus:${t.interactive.accent};
  color-scheme:dark;background:var(--ink);color:var(--foreground);font:16px/1.5 system-ui,sans-serif}
body,h1,h2,p{margin:0;overflow-wrap:anywhere}
main{width:min(100% - 40px,690px);margin:auto;padding:24px 0 48px}
p{color:var(--muted)}
.privacy,small{font-size:14px;display:block;color:var(--muted)}
.privacy{border-bottom:1px solid var(--surface);padding-bottom:18px}
section{display:flex;align-items:center;gap:32px;margin:32px 0}
section>div{min-width:0;flex:1}
.cover{display:block;width:38%}
img{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:contain}
h1{font-size:clamp(2rem,4vw,3rem);letter-spacing:-.04em;line-height:1.08;margin-bottom:8px;text-wrap:balance}
h2{font-size:24px;letter-spacing:-.025em;margin:6px 0}
a{color:inherit;text-decoration:none}
a:focus-visible,button:focus-visible{outline:3px solid var(--focus);outline-offset:4px}
button,input,.listen{font:inherit;color:inherit;min-height:46px;border-radius:${t.radius.md};border:1px solid var(--stroke);background:transparent;padding:10px 18px}
button,.listen{cursor:pointer;display:inline-flex;justify-content:center;align-items:center;font-weight:600;gap:9px}
.listen{margin-top:22px;color:var(--ink);background:var(--foreground);border:none}
@media (hover: hover) and (pointer: fine) {
.listen:hover{background:var(--hover)}
button:enabled:hover{background:var(--surface)}
}
.submit{display:flex;align-items:center;gap:24px;border-block:1px solid var(--surface);padding:20px 0;margin-bottom:24px}
.submit button{flex:none}
iframe{display:block;width:100%;border:0;border-radius:${t.radius.lg}}
dialog{margin:auto 0 0 auto;background:var(--ink);color:inherit;width:min(100%,460px);max-width:100%;height:100dvh;max-height:100dvh;border:1px solid var(--surface);padding:24px}
dialog::backdrop{background:color-mix(in srgb, var(--ink) 70%,transparent)}
.close{float:right;border:none;width:46px;font-size:26px;line-height:1}
label{display:grid;gap:6px;margin:22px 0;font-size:15px}
input,button:disabled{width:100%;opacity:.62;cursor:not-allowed}
@media(max-width:600px){
main{padding-top:16px}
section,.submit{flex-direction:column;text-align:center;gap:16px}
section{margin:22px 0}
.cover{width:min(60vw,224px)}
section>div,.listen,.submit button{width:100%}
.submit{gap:10px;padding:16px 0;border-top:0;margin-top:-22px}
dialog{height:auto;border-radius:${t.radius['2xl']} ${t.radius['2xl']} 0 0;padding-bottom:max(24px,env(safe-area-inset-bottom))}
}`;

export function renderDraft(draft: {
  curator: string;
  title: string;
  playlistId: string;
  cover?: string;
  nonce: string;
}) {
  const curator = escapeHtml(draft.curator);
  const id = encodeURIComponent(draft.playlistId);
  const link = `href="https://open.spotify.com/playlist/${id}" rel="noreferrer"`;
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
<meta name="referrer" content="no-referrer"><title>Private playlist draft</title>
<meta name="description" content="Private playlist draft."><style nonce="${draft.nonce}">${css}</style>
</head><body><main>
<p class="privacy">Private draft for ${curator}. Only people with this link can see it.</p>
<section>
${draft.cover ? `<a class="cover" ${link} aria-label="View playlist on Spotify"><img alt="" referrerpolicy="no-referrer" src="${escapeHtml(draft.cover)}"></a>` : ''}
<div><h1><a ${link}>${escapeHtml(draft.title)}</a></h1><p>Picked by ${curator}</p>
<a class="listen" ${link}><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path fill="currentColor" d="M1 1L13 8 1 15Z"/></svg>Listen</a></div>
</section>
<div class="submit"><button type="button" aria-haspopup="dialog">Submit a Song</button>
<small>Songs come here, not to your email. You pick how many a week.</small></div>
<iframe title="Spotify playlist" loading="lazy" referrerpolicy="no-referrer" allow="encrypted-media" height="352" src="https://open.spotify.com/embed/playlist/${id}"></iframe>
</main>
<dialog aria-labelledby="heading" aria-describedby="preview">
<button class="close" type="button" aria-label="Close">×</button>
<h2 id="heading">Submit a Song</h2>
<p id="preview">Preview. Songs can't be sent yet.</p>
<label>Song link<input disabled placeholder="Paste a song link"></label>
<label>Email<input disabled placeholder="Your email address"></label>
<button type="button" disabled>Submit a Song</button>
</dialog>
<script nonce="${draft.nonce}">
const drawer=document.querySelector('dialog');
document.querySelector('.submit button').onclick=()=>drawer.showModal();
document.querySelector('.close').onclick=()=>drawer.close();
const cover=document.querySelector('img');
if(cover){cover.onerror=()=>cover.parentElement.remove();if(cover.complete&&!cover.naturalWidth)cover.onerror()}
</script></body></html>`;
}
