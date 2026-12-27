// One-time measurement (branch only, never merged): what is publicly listed for
// a fixed set of artists, by asset type, from free official endpoints.
const UA = 'Jovie/1.0.0 (https://jov.ie)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const last = {};
const gap = { 'musicbrainz.org': 1150, 'api.deezer.com': 160, 'itunes.apple.com': 3100 };
async function get(url, tries = 8) {
  const host = new URL(url).hostname;
  for (let i = 0; i < tries; i++) {
    const wait = (last[host] ?? 0) + (gap[host] ?? 250) - Date.now();
    if (wait > 0) await sleep(wait);
    last[host] = Date.now();
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (r.status === 404 || r.status === 401 || r.status === 400) return { _status: r.status };
      if (r.ok) return await r.json();
      if (r.status === 403 && host !== 'api.deezer.com') return { _status: 403 };
    } catch {}
    await sleep(1500 * (i + 1));
  }
  return { _status: 'refused' };
}
// [name, tier, hint matched against disambiguation/country/type]
const A = [
  ['Tim White','small',null,'51972833-bb04-46b7-9401-45a5ab449ebd'],
  ['Fred again..','big'],['Charli xcx','big'],['ROSALÍA','big'],['Peggy Gou','big'],['Bicep','big'],['Disclosure','big'],['Billie Eilish','big'],
  ['Elderbrook','mid'],['TOKiMONSTA','mid'],['Nia Archives','mid'],['Men I Trust','mid'],['Channel Tres','mid'],['LP Giobbi','mid'],['SG Lewis','mid'],['Yumi Zouma','mid'],
  ['Mree','small'],['Yeek','small'],['Autograf','small'],['Chrome Sparks','small'],['Wafia','small'],['Emancipator','small'],['Kllo','small'],['Shallou','small'],
  ['Nirvana','namesake',/90s|grunge|US/i],['Phoenix','namesake',/French/i],['MUNA','namesake',/US|pop|Los/i],['Ghost','namesake',/Swed/i],['Sasha','namesake',/DJ|Welsh/i],['Tourist','namesake',/UK|electronic|William/i],
];
const norm = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
const out = [];
for (const [name, tier, hint, fixed] of A.filter(a => a[0] === ['SG Lewis', 'TOKiMONSTA', 'Sasha', 'Wafia', 'Mree'][Number(process.argv[2])])) {
  const s = await get(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(`artist:"${name}"`)}&fmt=json&limit=25`);
  const same = (s.artists ?? []).filter(a => norm(a.name) === norm(name));
  const pick = fixed ?? (hint ? same.find(a => hint.test(`${a.disambiguation} ${a.country}`)) : same[0])?.id;
  const row = { name, tier, namesakes: same.length, mbid: pick ?? null };
  if (pick) {
    const a = await get(`https://musicbrainz.org/ws/2/artist/${pick}?inc=url-rels&fmt=json`);
    row.dis = a.disambiguation; row.country = a.country;
    row.rels = (a.relations ?? []).filter(r => !r.ended).map(r => [r.type, r.url?.resource]);
    const rg = await get(`https://musicbrainz.org/ws/2/release-group?artist=${pick}&limit=1&fmt=json`);
    row.releaseGroups = rg['release-group-count'];
    const ev = await get(`https://musicbrainz.org/ws/2/event?artist=${pick}&limit=1&fmt=json`);
    row.events = ev['event-count'];
    const vid = await get(`https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(`arid:${pick} AND video:true`)}&limit=1&fmt=json`);
    row.mbVideos = vid.count;
    const find = re => row.rels.map(r => r[1]).find(u => re.test(u ?? ''));
    const wd = find(/wikidata\.org\/wiki\/Q/);
    if (wd) {
      const q = wd.split('/').pop();
      const w = await get(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${q}&format=json`);
      const c = p => (w.claims?.[p] ?? []).filter(x => x.rank !== 'deprecated' && !x.qualifiers?.P582).map(x => x.mainsnak?.datavalue?.value);
      row.wd = { q, youtube: c('P2397'), soundcloud: c('P3040'), instagram: c('P2003'), image: c('P18').length, bandsintown: c('P7195'), songkick: c('P3478'), setlist: c('P3192'), apple: c('P2850'), spotify: c('P1902'), deezer: c('P2722'), site: c('P856') };
    }
    const dz = find(/deezer\.com\/(?:\w\w\/)?artist\/\d+/)?.match(/artist\/(\d+)/)?.[1] ?? row.wd?.deezer?.[0];
    if (dz) { const d = await get(`https://api.deezer.com/artist/${dz}`); const al = await get(`https://api.deezer.com/artist/${dz}/albums?limit=100`); row.deezer = { id: dz, name: d.name, albums: al.total ?? al.data?.length, fans: d.nb_fan, picture: !!d.picture_xl }; }
    const ap = find(/(music|itunes)\.apple\.com\/.*artist/)?.match(/(\d{5,})/)?.[1] ?? row.wd?.apple?.[0];
    if (ap) {
      const mv = await get(`https://itunes.apple.com/lookup?id=${ap}&entity=musicVideo&limit=200`);
      const al = await get(`https://itunes.apple.com/lookup?id=${ap}&entity=album&limit=200`);
      const k = (mv.results ?? []).filter(x => x.kind === 'music-video');
      row.apple = { id: ap, name: mv.results?.[0]?.artistName, videos: k.length, videosOwn: k.filter(x => String(x.artistId) === ap).length, sample: k.slice(0, 3).map(x => x.trackName), albums: (al.results ?? []).filter(x => x.collectionType).length };
    }
    const sc = find(/soundcloud\.com\//) ?? (row.wd?.soundcloud?.[0] ? `https://soundcloud.com/${row.wd.soundcloud[0]}` : null);
    if (sc) { const o = await get(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(sc)}`); row.soundcloud = { url: sc, status: o._status ?? 200, author: o.author_name, title: o.title }; }
    const yt = row.wd?.youtube?.[0] ?? find(/youtube\.com\/channel\/UC/)?.match(/(UC[\w-]{22})/)?.[1];
    if (yt) { const o = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/playlist?list=UU${yt.slice(2)}`)}`); row.youtube = { channel: yt, status: o._status ?? 200, author: o.author_name, title: o.title }; }
  }
  out.push(row);
  row.at = Math.round(performance.now() / 1000);
  console.log('ROW ' + JSON.stringify(row));
}
for (const u of ['https://www.youtube.com/robots.txt', 'https://soundcloud.com/robots.txt']) {
  const r = await fetch(u, { headers: { 'User-Agent': UA } }).then(r => r.text()).catch(String);
  console.log('ROBOTS ' + u + '\n' + r.slice(0, 2500));
}
