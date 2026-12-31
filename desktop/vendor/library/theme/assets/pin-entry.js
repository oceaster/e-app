(() => {
  // Five columns per glyph, with each row encoded as a five-bit mask.
  function addPinDisplay(input, keypad) {
    const glyphs = {
      A: [14,17,17,31,17,17,17], C: [14,17,16,16,16,17,14],
      D: [30,17,17,17,17,17,30], S: [15,16,16,14,1,1,30],
      E: [31,16,16,30,16,16,31], N: [17,17,25,21,19,17,17],
      T: [31,4,4,4,4,4,4], R: [30,17,17,30,20,18,17],
      P: [30,17,17,30,16,16,16], I: [31,4,4,4,4,4,31],
      W: [17,17,17,21,21,21,10],
    };
    const display = document.createElement('div');
    display.className = 'pin-display';
    const banner = document.createElement('span');
    banner.className = 'pin-banner';
    banner.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const dots = document.createElementNS(svg.namespaceURI, 'path');
    function render() {
      const text = input.placeholder;
      svg.setAttribute('viewBox', `0 0 ${7*text.length-2} 7`);
      let path = '';
      [...text].forEach((letter, i) => {
        glyphs[letter]?.forEach((row, y) => {
          for (let x = 0; x < 5; x++) {
            if (row & (16 >> x)) path += `M${7*i+x+.5} ${y+.5}h.01`;
          }
        });
      });
      dots.setAttribute('d', path);
    }
    render();
    new MutationObserver(render).observe(input, { attributes: true, attributeFilter: ['placeholder'] });
    svg.append(dots);
    banner.append(svg);
    input.before(display);
    display.append(input, banner);
    const keys = keypad.querySelectorAll('button');
    const syncKeys = () => keys.forEach(key => { key.disabled = input.disabled; });
    syncKeys();
    new MutationObserver(syncKeys).observe(input, { attributes: true, attributeFilter: ['disabled'] });
  }

  function addKeypad(input) {
    const keypad = document.createElement('div');
    keypad.className = 'pin-keypad';
    keypad.setAttribute('role', 'group');
    keypad.setAttribute('aria-label', 'PIN keypad');
    const submit = input.form.querySelector('[type="submit"]');
    const bottom = submit ? ['Delete', '0'] : ['Clear', '0', 'Delete'];
    for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ...bottom]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = key;
      // The letters a phone's keypad prints under its digits: the shape thumbs already know.
      const letters = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' }[key];
      if (submit && /^[0-9]$/.test(key)) {
        button.setAttribute('aria-label', key);
        button.innerHTML = `<span class="pin-digit">${key}</span><span class="pin-letters" aria-hidden="true">${letters || ''}</span>`;
      }
      if (key === 'Delete') button.setAttribute('aria-label', 'Delete last digit');
      if (submit && key === 'Delete') {
        button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-7-7zM12 9l6 6m0-6-6 6"/></svg>';
      }
      button.addEventListener('click', () => {
        if (input.disabled) return;
        if (key === 'Clear') input.value = '';
        else if (key === 'Delete') input.value = input.value.slice(0, -1);
        else if (input.value.length < input.maxLength) input.value += key;
        input.focus();
      });
      keypad.append(button);
    }
    if (submit) {
      submit.setAttribute('aria-label', 'Unlock e-server');
      submit.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0M12 14v3"/></svg>';
      keypad.append(submit);
    }
    input.addEventListener('input', () => { input.value = input.value.replace(/[^0-9]/g, '').slice(0, input.maxLength); });
    input.after(keypad);
    return keypad;
  }

  // Digits can go straight to the PIN while Tab and Enter still work on the controls.
  function captureKeys(input, active) {
    const refocus = () => {
      if (active() && !input.disabled && document.activeElement !== input) input.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', event => {
      if (!active() || input.disabled || document.querySelector('#pin-reset[open]') ||
          event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (event.key === 'Enter') {
        if (event.target.closest?.('button, a')) return;
        event.preventDefault();
        input.form?.requestSubmit();
        return;
      }
      if (event.target === input) return;
      if (/^[0-9]$/.test(event.key)) {
        if (input.value.length < input.maxLength) input.value += event.key;
      } else if (event.key === 'Backspace') {
        input.value = input.value.slice(0, -1);
      } else return;
      event.preventDefault();
      refocus();
    }, true);
    return refocus;
  }

  // THE SAME SCREEN, ASKED ON PURPOSE (Owen, 2026-12-28): System > Settings has the owner enter a PIN
  // on the lock screen's own pad, with Cancel where the way back is. Each step takes one PIN; a step
  // that throws says why and is asked again, or starts `back` steps earlier.
  const asking = document.getElementById('pin-ask-template')?.content.querySelector('.pin-screen');
  if (asking) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog pin-page';
    dialog.id = 'server-pin-ask';
    dialog.append(asking.cloneNode(true));
    document.body.append(dialog);
    const input = dialog.querySelector('#pin');
    const submit = dialog.querySelector('#pin-submit');
    const feedback = dialog.querySelector('#pin-feedback');
    const cancel = dialog.querySelector('#pin-back');
    cancel.hidden = false;
    cancel.setAttribute('role', 'button');
    cancel.addEventListener('click', event => { event.preventDefault(); dialog.close(); });
    addPinDisplay(input, addKeypad(input));
    submit.setAttribute('aria-label', 'Continue');
    submit.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    captureKeys(input, () => dialog.open);
    let run = null;
    function show(problem = '') {
      const step = run.steps[run.at];
      input.value = '';
      input.placeholder = step.banner;
      input.disabled = submit.disabled = false;
      const words = document.createElement('p');
      words.className = 'pin-asks';
      words.textContent = step.words;
      const error = document.createElement('p');
      error.className = 'pin-error';
      error.textContent = problem;
      feedback.replaceChildren(...(problem ? [error] : []), words);
      input.focus();
    }
    input.form.addEventListener('submit', async event => {
      event.preventDefault();
      const mine = run;
      if (!mine || input.disabled) return;
      const pin = input.value;
      input.disabled = submit.disabled = true;
      let problem = '';
      try {
        await mine.steps[mine.at].take(pin);
        mine.at++;
      } catch (failure) {
        problem = failure.message;
        mine.at -= failure.back || 0;
      }
      if (run !== mine) return;  // cancelled meanwhile
      if (mine.at < mine.steps.length) show(problem);
      else dialog.close();
    });
    dialog.addEventListener('close', () => {
      const ended = run;
      run = null;
      input.value = '';
      ended?.resolve();
    });
    window.easterAskPin = (label, steps) => new Promise(resolve => {
      run = { steps, at: 0, resolve };
      dialog.setAttribute('aria-label', label);
      dialog.showModal();
      show();
    });
    return;
  }

  // THREE DIFFERENT ANSWERS, NEVER ONE (Owen, 2026-12-23: the lock said the e-server was offline
  // when it was not). No reply at all is the network; a reply that is not the server's JSON is a
  // gate or proxy page, which a fresh sign-in gets past; anything else is the server's own word.
  const UNREACHABLE = 'Could not reach this e-server. Check your connection and try again.';
  async function unlock(pin) {
    let response;
    try {
      response = await fetch('/auth', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, resume: true }), signal: AbortSignal.timeout(15000),
      });
    } catch { return { unreachable: true }; }
    try { return await response.json(); } catch { return { expired: true }; }
  }

  // THE WAY BACK, for the sign-in page and the lock over the app alike. A control that cannot act
  // is shown disabled, never hidden (the bridge is the desktop app's own).
  function wireBack(back) {
    if (!back) return;
    const bridge = [window.eServerClient, window.eServerSetup, window.eServerChrome]
      .find(gate => typeof (gate?.backToServers || gate?.servers) === 'function');
    back.hidden = false;
    if (!bridge) { back.setAttribute('aria-disabled', 'true'); back.title = 'Only available in e-app.'; }
    back.addEventListener('click', event => {
      event.preventDefault();
      if (!bridge || back.hasAttribute('aria-disabled')) return;
      back.setAttribute('aria-disabled', 'true');
      Promise.resolve((bridge.backToServers || bridge.servers)()).catch(() => back.removeAttribute('aria-disabled'));
    });
  }

  function refusal(reply) {
    if (reply.expired) return 'This session has expired. Reopen the server to sign in again.';
    const minutes = Math.ceil(reply.block / 60);
    return minutes > 0 ? `PIN entry is temporarily locked. Try again in ${minutes === 1 ? 'a minute' : minutes + ' minutes'}.` : 'Wrong PIN.';
  }

  let attempt = 0;
  let lockTimer;
  function setLock(pin, locked) {
    clearTimeout(lockTimer);
    lockTimer = null;
    pin.placeholder = locked ? 'ACCESS DENIED' : 'ENTER PIN';
    pin.disabled = pin.form.querySelector('[type="submit"]').disabled = locked;
    if (!locked) pin.focus();
  }
  function refused(pin, feedback, reply) {
    feedback.textContent = refusal(reply);
    if (!(reply.block > 0)) return;
    setLock(pin, true);
    lockTimer = setTimeout(() => {
      feedback.textContent = '';
      setLock(pin, false);
    }, reply.block * 1000);
    void offerReset(feedback, pin, reply.block);
  }
  async function offerReset(feedback, pin, seconds) {
    const bridge = window.eServerClient?.pinRecovery ? window.eServerClient : window.eServerChrome;
    const serial = ++attempt;
    document.getElementById('pin-reset-action')?.remove();
    if (!bridge?.pinRecovery || !(seconds > 0)) return;
    const expires = Date.now() + seconds * 1000;
    let challenge;
    try { challenge = await bridge.pinRecovery(); } catch { return; }
    if (!challenge || serial !== attempt || expires <= Date.now()) return;
    const issued = Date.now();
    const action = document.createElement('a');
    action.href = '#pin-reset';
    action.id = 'pin-reset-action';
    action.textContent = 'Reset PIN lock.';
    (feedback.querySelector('.pin-lockout') || feedback).append(' ', action);
    const expiry = setTimeout(() => action.remove(), Math.min(2147483647, expires - Date.now()));
    action.onclick = async event => {
      event.preventDefault();
      if (action.hasAttribute('aria-disabled')) return;
      // Longer PIN penalties can outlive the short recovery challenge.
      if (Date.now() - issued > 8 * 60 * 1000) {
        action.setAttribute('aria-disabled', 'true');
        try { challenge = await bridge.pinRecovery(); } catch { challenge = ''; }
        action.removeAttribute('aria-disabled');
        if (!challenge || !action.isConnected) { action.remove(); return; }
      }
      const box = document.createElement('dialog');
      box.id = 'pin-reset';
      box.setAttribute('aria-labelledby', 'pin-reset-title');
      box.innerHTML = `<h2 id="pin-reset-title">Reset PIN lock</h2>
        <p>This restores your attempts on this server. You’ll still need your PIN.</p>
        <form><label for="pin-reset-password">Easter Company password</label>
        <input id="pin-reset-password" type="password" autocomplete="current-password" required maxlength="128">
        <button type="submit">Continue</button></form>
        <p role="status"></p><div class="pin-providers"></div>
        <button type="button" class="pin-cancel">Cancel</button>`;
      document.body.append(box);
      const form = box.querySelector('form');
      const password = form.querySelector('input');
      const status = box.querySelector('[role=status]');
      const list = box.querySelector('.pin-providers');
      const stop = new AbortController();
      let done = false;
      async function send(step, values = {}) {
        const response = await fetch('/auth/pin-reset', {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ step, challenge, ...values }), signal: stop.signal,
        });
        const reply = await response.json();
        if (!response.ok) throw Error(reply.detail || 'Start the reset again.');
        return reply;
      }
      box.onclose = () => {
        stop.abort();
        box.remove();
        if (!done) {
          void fetch('/auth/pin-reset', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ step: 'cancel', challenge }),
          }).catch(() => {});
          if (action.isConnected) void offerReset(feedback, pin, (expires - Date.now()) / 1000);
        }
      };
      box.querySelector('.pin-cancel').onclick = () => box.close();
      async function verify(provider) {
        for (const button of list.children) button.disabled = true;
        status.textContent = 'Opening sign-in…';
        try {
          const { url } = await send('provider', { provider });
          const open = bridge.pinProvider || bridge.openExternal;
          if (!url || !open || !await open(url)) throw Error('Could not open your browser. Restart the reset.');
          status.textContent = 'Sign in using your browser, then return here.';
          while (box.open) {
            await new Promise(resolve => setTimeout(resolve, 1800));
            if (!box.open) return;
            const result = await send('finish');
            if (result.pending) continue;
            if (!result.ok) throw Error('Start the reset again.');
            done = true;
            clearTimeout(expiry);
            action.remove();
            box.close();
            if (!pin.closest('#server-pin-lock')) { location.reload(); return; }
            feedback.textContent = 'PIN attempts reset. Enter your server PIN.';
            pin.value = '';
            setLock(pin, false);
            return;
          }
        } catch (error) { status.textContent = error.message; }
      }
      form.onsubmit = async event => {
        event.preventDefault();
        const value = password.value;
        password.value = '';
        password.disabled = form.querySelector('button').disabled = true;
        status.textContent = 'Checking your password…';
        try {
          const { providers } = await send('password', { password: value });
          form.hidden = true;
          status.textContent = providers.length ? 'Confirm with a linked account.' : 'No linked sign-in provider is available.';
          const names = { microsoft: 'Microsoft', google: 'Google', discord: 'Discord', steam: 'Steam' };
          for (const provider of providers) {
            const button = document.createElement('button');
            button.textContent = 'Login with ' + names[provider];
            button.onclick = () => verify(provider);
            list.append(button);
          }
          list.firstChild?.focus();
        } catch (error) {
          status.textContent = error.message;
          password.disabled = form.querySelector('button').disabled = false;
          password.focus();
        }
      };
      box.showModal();
      password.focus();
    };
  }

  // ONE SCREEN, TWO PLACES. The sign-in page and the lock over the app are the same markup
  // (api/app.py pin_screen_markup); this gives either copy its keypad, display, way back and
  // resume. `done` is what a successful unlock means where it is: reload the page, or close the lock.
  function pinScreen(root, done) {
    const input = root.querySelector('#pin');
    const form = input.form;
    const feedback = root.querySelector('#pin-feedback');
    const button = root.querySelector('#pin-submit');
    wireBack(root.querySelector('#pin-back'));
    addPinDisplay(input, addKeypad(input));
    if (input.disabled) void offerReset(feedback, input, Number(form.dataset.block));
    if (form.dataset.pinResume) form.addEventListener('submit', async event => {
      event.preventDefault();
      const pin = input.value;
      input.disabled = button.disabled = true;
      feedback.textContent = 'Unlocking…';
      const reply = await unlock(pin);
      if (reply.ok) {
        document.getElementById('pin-reset-action')?.remove();
        feedback.textContent = '';
        done();
      } else if (reply.unreachable) {
        feedback.textContent = UNREACHABLE;
      } else if (reply.expired) {
        // THIS SESSION CANNOT BE RESUMED, so no PIN typed here could ever work: hand over to a
        // fresh sign-in, which is what restarting the app used to be the only way to reach.
        signInAgain();
        return;
      } else {
        refused(input, feedback, reply);
      }
      input.value = '';
      if (!lockTimer) setLock(input, false);
    });
    return input;
  }
  // The server's own gate, on this same address, asks for the PIN afresh.
  function signInAgain() { location.reload(); }

  const initial = document.getElementById('pin');
  if (initial) {
    pinScreen(document, () => location.reload());
    captureKeys(initial, () => true)();
    return;
  }
  const template = document.getElementById('pin-screen-template');
  if (!document.getElementById('shell-content') || !template) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'dialog pin-page';
  dialog.id = 'server-pin-lock';
  dialog.setAttribute('aria-label', 'e-server locked');
  dialog.append(template.content.cloneNode(true));
  const music = document.createElement('div');
  music.id = 'pin-music-controls';
  dialog.querySelector('.pin-screen').append(music);
  document.body.append(dialog);
  const input = pinScreen(dialog, () => {
    dialog.close();
    window.dispatchEvent(new Event('easter:pin-unlocked'));
  });
  captureKeys(input, () => dialog.open);
  dialog.addEventListener('cancel', event => event.preventDefault());

  let pending = false;
  let lastActivity = -Infinity;
  async function check(activity = false) {
    if (pending || dialog.open) return;
    pending = true;
    try {
      if (!activity && performance.now() - lastActivity >= 15000) {
        const embeddedVideo = window.eServerChrome?.hasPlayingEmbeddedVideo;
        activity = Boolean(window.hasPlayingVideo?.(document, !embeddedVideo));
        if (!activity && embeddedVideo) activity = await embeddedVideo().catch(() => false);
      }
      if (activity && performance.now() - lastActivity < 15000) return;
      const response = await fetch('/auth/session', {
        method: activity ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const state = await response.json();
      if (activity) lastActivity = performance.now();
      if (state.alive === false && state.resumable === false) { signInAgain(); return; }
      if (state.alive === false) {
        dialog.showModal();
        window.dispatchEvent(new Event('easter:pin-locked'));
        input.focus();
      }
    } catch {
      // A failed poll gives no new session status. The next poll checks again.
    } finally {
      pending = false;
    }
  }

  for (const name of ['pointerdown', 'keydown']) {
    window.addEventListener(name, event => { if (event.isTrusted) void check(true); }, { passive: true });
  }
  window.addEventListener('easter:session-activity', () => void check(true));
  window.addEventListener('easter:session-check', () => void check());
  window.addEventListener('focus', () => void check());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  setInterval(() => void check(), 5000);
  void check(true);
})();
