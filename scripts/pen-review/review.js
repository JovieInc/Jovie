const find = selector => document.querySelector(selector);
const endpoint = location.pathname.replace('/proposal/', '/data/');
const statusLine = find('[role=status]');
const select = find('select');
const form = find('form');
const render = find('#render');

async function showProposal() {
  const response = await fetch(endpoint);
  if (!response.ok) throw new Error();
  const { version, name, geometry, pins } = await response.json();
  const { w, h, nodes } = JSON.parse(geometry);
  find('h1').textContent = name;
  render.src = `/image/${version}`;
  await render.decode();
  for (const node of nodes)
    select.add(new Option(`${node.label} · ${node.id}`, node.id));
  select.onchange = () => {
    const node = nodes.find(n => n.id === select.value);
    const target = find('#target');
    target.hidden = !node;
    if (node)
      Object.assign(target.style, {
        left: `${(100 * node.x) / w}%`,
        top: `${(100 * node.y) / h}%`,
        width: `${(100 * node.w) / w}%`,
        height: `${(100 * node.h) / h}%`,
      });
  };
  render.onclick = event => {
    const x = (event.offsetX * w) / render.width;
    const y = (event.offsetY * h) / render.height;
    const hit = nodes
      .filter(n => x >= n.x && y >= n.y && x < n.x + n.w && y < n.y + n.h)
      .sort((a, b) => b.d - a.d)[0];
    select.value = hit?.id ?? '';
    select.onchange();
    if (hit) find('textarea').focus({ preventScroll: true });
  };
  for (const pin of pins.reverse()) {
    const item = document.createElement('article');
    const text = document.createElement('p');
    text.textContent = pin.statement;
    item.append(`${pin.resolved ? 'Closed' : 'Open'} · ${pin.element}`, text);
    for (const [label, image] of [
      ['Before', pin.version],
      ['After', pin.resolved],
    ]) {
      if (!image) continue;
      const link = document.createElement('a');
      link.href = `/image/${image}`;
      link.textContent = label;
      item.append(link);
    }
    find('section').append(item);
  }
  statusLine.textContent = pins.length ? '' : 'No comments yet.';
  form.hidden = false;
  const id = crypto.randomUUID();
  form.onsubmit = async event => {
    event.preventDefault();
    const button = find('button');
    button.disabled = true;
    try {
      const result = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          version,
          element: select.value,
          statement: find('textarea').value,
          lasting: find('input').checked,
        }),
      });
      if (result.ok) return location.reload();
      if (result.status === 409) {
        statusLine.textContent =
          'Check your comment or refresh to see the latest render.';
        return;
      }
      throw new Error();
    } catch {
      statusLine.textContent = 'Comment not confirmed. Try again.';
    } finally {
      button.disabled = false;
    }
  };
}

showProposal().catch(() => {
  statusLine.textContent =
    'Proposal unavailable. Check your access and refresh.';
});
