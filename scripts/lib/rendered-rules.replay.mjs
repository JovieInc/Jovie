/**
 * Tim's own catches of 2026-12-25 and 26, as small pages: what he saw, and the
 * same thing put right. The rules must stop the first and pass the second.
 * Names and numbers are invented; sizes and colours are the ones that shipped.
 */
const page = (body, css = '') =>
  `<style>*{box-sizing:border-box}body{margin:0;background:#0a0b0d;color:#eee;font:12px/16px sans-serif}aside{width:228px;padding:8px}button{font:inherit;color:inherit;border:0;background:none}dl{display:grid;gap:8px}dl div{display:flex;gap:8px}dd,p,h2,h3{margin:0;font-size:12px}ul{margin:0;padding:0;list-style:none}li,tr{height:40px}${css}</style>${body}`;

const card = css =>
  page(
    '<aside data-sidebar><section class="card"><span>What’s new</span><h2>Your latest releases</h2><a class="go" href="#">Read update</a></section></aside>',
    `.card{display:flex;flex-direction:column;justify-content:space-between;width:212px;height:160px;padding:12px;border-radius:20px;background:#0b1020 linear-gradient(90deg,#0b1020,#1c2c5e);${css}}.go{align-self:flex-start;height:28px;padding:6px 12px;border-radius:999px;background:#2b2c30}`
  );

const sidebarRow = css =>
  page(
    '<aside data-sidebar><a class="row" href="#">Confirm it’s you</a></aside>',
    `.row{display:flex;width:212px;height:44px;padding:12px;border-radius:8px;${css}}`
  );

const rows = opacity =>
  page(
    `<ul>${['Finish the pitch', 'Send the artwork', 'Book the studio']
      .map(
        title =>
          `<li><span>${title}</span><button class="more" aria-haspopup="menu" aria-label="More">…</button></li>`
      )
      .join('')}</ul>`,
    `.more{width:24px;height:24px;opacity:${opacity}}`
  );

const facts = pairs =>
  page(
    `<article><h3>Your catalog</h3><dl>${pairs
      .map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`)
      .join('')}</dl></article>`
  );

const section = after =>
  page(
    `<aside data-sidebar><section><h3>Release date</h3><p>March 4</p></section><section><h3>Documents</h3>${after}</section></aside>`
  );

const swatch = colour =>
  page(
    '<main><div class="glow"></div><h2>One link</h2></main>',
    `.glow{width:240px;height:120px;background:${colour}}`
  );

export const REPLAY = [
  {
    // He kept the card, its picture and the round button; the border went.
    catches: [116],
    said: 'the what’s new banner has like a border on it … before you even hover',
    rule: 'quiet-at-rest',
    bad: card('border:1px solid #26272b;'),
    good: card(''),
  },
  {
    catches: [95],
    said: 'confirm its you needs design',
    rule: 'quiet-at-rest',
    bad: sidebarRow('border:1px solid #26272b;'),
    good: sidebarRow(''),
  },
  {
    catches: [68, 80],
    said: 'I’m still seeing all the ellipsis menus show up at once instead of on individual items',
    rule: 'row-menu-on-hover',
    bad: rows(1),
    good: rows(0),
  },
  {
    catches: [100],
    said: 'the sidebars neeed cleanup why is docs there',
    rule: 'empty-section',
    bad: section('<p>No documents yet.</p>'),
    good: section('<p>No documents yet.</p><button>Add a document</button>'),
  },
  {
    catches: [113, 115, 118],
    said: 'look at how bad the data is',
    rule: 'mostly-empty-facts',
    bad: facts([
      ['Links to fix', '1 open'],
      ['Duplicates', '0 to review'],
      ['Playlists', '0 found'],
      ['Stats', 'Not connected'],
    ]),
    good: facts([
      ['Songs', '243'],
      ['Releases', '148'],
      ['Links', '1'],
    ]),
  },
  {
    catches: [113, 115],
    said: 'This is what you get when you hit your first experience after a payment',
    rule: 'inside-words',
    bad: page('<main><p>No attested files live</p></main>'),
    good: page('<main><p>Add your first download</p></main>'),
  },
  {
    catches: [44],
    said: 'this is what I’m seeing right now',
    rule: 'inside-words',
    bad: page('<main><p>Signup checks are on hold</p></main>'),
    good: page(
      '<main><p>Sign-up is paused. We’ll email you when it opens.</p></main>'
    ),
  },
  {
    catches: [91],
    said: '(a picture of the red "signal timed out" line)',
    rule: 'inside-words',
    bad: page('<main><p role="alert">signal timed out</p></main>'),
    good: page(
      '<main><p role="alert">Checkout didn’t open. Nothing was charged.</p></main>'
    ),
  },
  {
    catches: [19, 23, 33],
    said: 'organige is proabbly not the right chouise our color rules would pick different',
    rule: 'accent-hue',
    bad: swatch('#e8762d'),
    good: swatch('#6d5cf6'),
  },
  {
    catches: [23, 88],
    said: 'our accent colors of blue and pink and purple etc shuld be powering those',
    rule: 'accent-hue',
    bad: swatch('#1f8f7f'),
    good: swatch('#3f7cf4'),
  },
];
