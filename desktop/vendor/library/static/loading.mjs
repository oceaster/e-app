// ONE LOADER IDIOM (ticket 581abca8), for the FIRST load of a view.
//
// system.css declares the two shapes once — a ring (`.ec-wait`) and skeleton blocks
// (`.ec-skel`); this builds the nodes, so no surface invents a third. The words are the
// visually hidden copy of the live region rather than bare text on an empty screen, and the
// region is marked busy while it waits (Owen's complaint, api/surfaces.py:237).
//
// `waiting` is for a view whose content is a place of its own: the ring stands where the
// content will be. When the content space is a grid or a list that a skeleton fills, call
// `skeleton` on THAT container and `quietWords` on the status line instead. A short status
// on a control that is already on screen (a busy button, feed access after switching
// account) stays text and does not come through here.

/** The ring plus the hidden words, inside `host`, which becomes the busy live region. The
    ring sits in its own wrapper so a later `status.textContent = 'saved'` on the same host is
    the plain line it was before: the host never wears the loader's own class. */
export function waiting(host, words) {
  const box = document.createElement('span');
  box.className = 'ec-wait';
  const ring = document.createElement('span');
  ring.className = 'ec-wait-ring';
  ring.setAttribute('aria-hidden', 'true');
  box.append(ring, copyOf(words));
  host.replaceChildren(box);
  host.setAttribute('aria-busy', 'true');
  return host;
}

/** Only the hidden words: the visible loader is a skeleton somewhere else on the screen. */
export function quietWords(host, words) {
  host.replaceChildren(copyOf(words));
  return host;
}

/** `count` skeleton blocks of `shape` (line | row | card | tile) filling `host`.
    `shape: 'tr'` fills a <tbody>: a browser drops a bare <div> out of a table, so the block
    goes inside a row's cell, `colspan` wide. */
export function skeleton(host, shape, count, colspan = 1) {
  const blocks = [];
  for (let index = 0; index < count; index++) {
    const block = document.createElement('div');
    block.className = 'ec-skel ec-skel-' + (shape === 'tr' ? 'row' : shape);
    block.setAttribute('aria-hidden', 'true');
    if (shape === 'tr') {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = colspan;
      cell.append(block);
      row.append(cell);
      row.setAttribute('aria-hidden', 'true');
      blocks.push(row);
    } else blocks.push(block);
  }
  host.replaceChildren(...blocks);
  host.setAttribute('aria-busy', 'true');
  return host;
}

/** The load is over: no loader and no busy flag left behind. */
export function settle(host) {
  host.replaceChildren();
  host.removeAttribute('aria-busy');
  return host;
}

function copyOf(words) {
  const copy = document.createElement('span');
  copy.className = 'ec-sr-only';
  copy.textContent = words;
  return copy;
}
