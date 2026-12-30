// Runs in the meeting page while recording. Reads who is there, who is speaking and Google Meet's captions.
// The only things it clicks are Meet's captions button and the caption language, and only while recording.
(() => {
  if (window.__debriefMeeting) return;
  window.__debriefMeeting = true;

  const all = (sel, root = document) => [...root.querySelectorAll(sel)];
  const has = (sel) => !!document.querySelector(sel);
  const clean = (s) =>
    (s ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\s*\((you|me|host|meeting host|co-host|guest|organi[sz]er|presenter|host, me|me, host)\)\s*$/i, '')
      .trim();
  const isYou = (s) => /\((you|me|host, me|me, host)\)\s*$/i.test((s ?? '').trim());
  /** Icon names written as text ("mic_off") are not people. */
  const ICON = /^(more_vert|mic|keep|devices|[a-z]+(_[a-z]+)+)$/;
  const nameOk = (s) => s && s.length < 80 && !ICON.test(s);

  // ---- small animations: Meet scrambles its class names, so a tile whose little voice icon keeps moving is speaking
  const moves = new Map();
  function onMoves(tileSelector, list) {
    const now = performance.now();
    const seen = new Set();
    for (const { target: el } of list) {
      const tile = el.closest?.(tileSelector);
      if (!tile || tile === el || seen.has(tile)) continue;
      if (el.offsetWidth > 72 || el.offsetHeight > 72 || el.closest('button,[role="tooltip"]') || el.textContent.trim()) continue;
      seen.add(tile);
      if (!moves.has(tile)) moves.set(tile, []);
      moves.get(tile).push(now);
    }
  }
  function isMoving(tile) {
    const recent = (moves.get(tile) ?? []).filter((t) => performance.now() - t < 900);
    moves.set(tile, recent);
    return recent.length >= 3;
  }

  // ---- live captions: whoever's line is growing is speaking (only the name is used)
  const captions = new Map();
  function captionSpeakers(rows) {
    const now = performance.now();
    const out = [];
    for (const { row, name, text } of rows) {
      const c = captions.get(row) ?? { text: '', at: -Infinity };
      if (c.text !== text) Object.assign(c, { text, at: now });
      captions.set(row, c);
      if (now - c.at < 1500 && nameOk(name)) out.push(name);
    }
    for (const row of captions.keys()) if (!row.isConnected) captions.delete(row);
    return out;
  }

  /** The meeting's own mute button, from its label: true, false or null (not found). */
  function muted() {
    // By icon first: the words on the button change with the language of the page, the icon doesn't.
    for (const b of all('[data-is-muted]')) {
      if (b.closest('[data-participant-id],li,[role="listitem"]')) continue;
      if (all('i,.google-symbols,.google-material-icons', b).some((i) => /^mic(_off|_none)?$/.test(i.textContent.trim())))
        return b.dataset.isMuted === 'true';
    }
    const teamsMic = document.querySelector('#microphone-button,[data-tid="toggle-mute"]');
    const teamsState = teamsMic?.getAttribute('data-state');
    if (/^(mic|unmuted)$/i.test(teamsState ?? '')) return false;
    if (/^(mic-?off|muted)$/i.test(teamsState ?? '')) return true;
    for (const b of all('button[aria-label],[role="button"][aria-label]')) {
      const label = b.getAttribute('aria-label');
      if (!/mic|mute|audio/i.test(label) || b.closest('[data-participant-id],li,[role="listitem"]')) continue;
      if (b.dataset.isMuted) return b.dataset.isMuted === 'true';
      if (/^(turn on (your )?mic|unmute)/i.test(label)) return true;
      if (/^(turn off (your )?mic|mute( my)?( mic| audio|$|,| \())/i.test(label)) return false;
    }
    return null;
  }

  const meet = {
    tile: '[data-participant-id]',
    inCall: () => all('.google-symbols,.google-material-icons').some((i) => i.textContent.trim() === 'call_end'),
    name(tile) {
      for (const el of all('.notranslate,[data-self-name],[data-name]', tile)) {
        if (el.closest('i')) continue;
        if (isYou(el.textContent)) this.self = clean(el.textContent);
        const s = clean(el.textContent);
        if (nameOk(s)) return s;
      }
      return '';
    },
    read() {
      const people = new Set();
      const active = new Set();
      for (const tile of all(this.tile)) {
        const name = this.name(tile);
        if (!name || /presentation/i.test(name)) continue;
        people.add(name);
        if (isMoving(tile)) active.add(name);
      }
      const panel = all('[role="list"][aria-label="Participants"] [role="listitem"]');
      const listed = panel.map((li) => clean(li.getAttribute('aria-label'))).filter(nameOk);
      const rows = capRows().map(rowParts);
      captionSpeakers(rows).forEach((n) => active.add(n));
      return { people: [...people, ...listed], active, self: this.self, complete: listed.length > 0 };
    },
  };

  const zoom = {
    inCall: () =>
      has('.footer__leave-btn-container,[class*="footer__leave-btn"],button[aria-label="Leave"],button[aria-label="End"]'),
    read() {
      const tileName = (t) => clean(t.querySelector('.video-avatar__avatar-footer span,.video-avatar__avatar-name')?.textContent);
      const active = all(
        '.speaker-active-container__video-frame,.gallery-video-container__video-frame--active,.speaker-bar-container__video-frame--active',
      ).map(tileName);
      const listed = all('.participants-item__display-name').map((e) => clean(e.textContent));
      const self = all('.participants-item__name-section,.participants-li').find((e) =>
        /\((me|host, me|co-host, me)\)/i.test(e.textContent),
      );
      return {
        people: [...all('.video-avatar__avatar').map(tileName), ...active, ...listed],
        active,
        self: clean(self?.querySelector('.participants-item__display-name')?.textContent),
        complete: listed.length > 0,
      };
    },
  };

  const teams = {
    inCall: () => has('#hangup-button,[data-tid="hangup-main-btn"],[data-tid="hangup-button"]'),
    read() {
      const tiles = all('[data-cid="calling-participant-stream"]').map((t) => ({
        name: clean((t.getAttribute('aria-label') ?? '').split(',')[0]),
        on: !!t.querySelector('[data-tid="voice-level-stream-outline"].vdi-frame-occlusion'),
      }));
      const listed = all('[data-tid^="participantsInCall-"]').map((e) =>
        clean((e.getAttribute('aria-label') ?? '').split(',')[0]),
      );
      const lines = all('[data-tid="closed-caption-text"]').map((row) => ({
        row,
        name: clean(row.parentElement?.previousElementSibling?.textContent),
        text: row.textContent,
      }));
      return {
        people: [...tiles.map((t) => t.name), ...listed],
        active: [...tiles.filter((t) => t.on).map((t) => t.name), ...captionSpeakers(lines)],
        self: '',
        complete: listed.length > 0,
      };
    },
  };

  /** Webex, and the fallback when a site changes its page: anything the page itself marks as speaking. */
  const SPEAKING =
    '[class*="active-speaker" i],[class*="activespeaker" i],[class*="is-speaking" i],[class*="is-talking" i],[aria-label*="is speaking" i],[aria-label*="is talking" i]';
  const other = {
    inCall: () => has('button[aria-label*="leave" i],button[title*="leave" i],[data-test*="leave" i],[data-test="end-call"]'),
    read() {
      const names = all(SPEAKING).map((e) => {
        const said = /^(.+?) is (speaking|talking)/i.exec(e.getAttribute('aria-label') ?? '');
        return clean(said?.[1] ?? e.querySelector('[class*="name" i]')?.textContent);
      });
      return { people: names, active: names, self: '', complete: false };
    },
  };

  let watching = false;
  const PAGE = Date.now().toString(36);
  const capSeen = new Map();
  let n = 0;
  /* ---------- captions: switched on, set to the class language, hidden from the teacher ---------- */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = f();
      if (v || Date.now() > end) return v || null;
      await wait(100);
    }
  };
  const iconText = (e) => /^[a-z0-9]+(_[a-z0-9]+)+$/.test(e) || e === 'closed_caption' || e === 'arrow_drop_down';
  const cap = { status: 'off', lang: 'mix', langOk: null, hidden: false, ours: false, run: 0 };
  const WANT = {
    en: [
      [/^en-IN$/i, /^English \(India\)/i],
      [/^en(-US)?$/i, /^English$/i],
    ],
    hi: [[/^hi(-IN)?$/i, /^(Hindi|हिन्दी|हिंदी)/i]],
  };
  const target = () => (cap.lang === 'en' ? 'en' : 'hi');
  const isLang = (t) => (target() === 'en' ? /^(English|अंग्रेज़ी|अंग्रेजी)/i.test(t) : /^(Hindi|हिन्दी|हिंदी)/i.test(t));
  function capBox() {
    const r = [...document.querySelectorAll('[role="region"][aria-label]')];
    return (
      r.find((e) => /caption|कैप्शन|subtitle/i.test(e.getAttribute('aria-label'))) ||
      document.querySelector('.nMcdL')?.closest('[role="region"]') ||
      // Never a part of the call itself: this box gets hidden.
      r.find((e) => e.getAttribute('tabindex') === '0' && !e.querySelector('[data-participant-id],[data-is-muted],video')) ||
      document.querySelector('.a4cQT') ||
      null
    );
  }
  // The caption area with its language menu, but nothing else from the call screen.
  function capArea() {
    let e = capBox();
    if (!e) return null;
    while (
      e.parentElement &&
      e.parentElement !== document.body &&
      !e.parentElement.querySelector('[data-participant-id],[data-is-muted],video') &&
      !e.parentElement.matches('[data-participant-id]')
    )
      e = e.parentElement;
    return e;
  }
  const CC_ICONS = ['closed_caption_off', 'closed_caption', 'translate_cc', 'closed_caption_disabled'];
  function capButton() {
    const all = [...document.querySelectorAll('button[aria-label],[role="button"][aria-label]')];
    return (
      all.find((b) => /turn (on|off) captions|कैप्शन (चालू|बंद)/i.test(b.getAttribute('aria-label'))) ||
      [...document.querySelectorAll('i,.google-symbols,.google-material-icons')]
        .find((e) => CC_ICONS.includes(e.textContent.trim()) && !e.closest('[role="region"]'))
        ?.closest('button,[role="button"]') ||
      null
    );
  }
  /** Meet keeps an empty caption box in the page all the time, so only its button says whether captions are on. */
  function capsOn() {
    const b = capButton();
    const pressed = b?.getAttribute('aria-pressed');
    if (pressed === 'true' || pressed === 'false') return pressed === 'true';
    const label = b?.getAttribute('aria-label') ?? '';
    if (/turn off captions|कैप्शन बंद/i.test(label)) return true;
    if (/turn on captions|कैप्शन चालू/i.test(label)) return false;
    return capRows().length > 0 ? true : null; // null: can't tell
  }
  const press = (el) => {
    for (const [K, t] of [
      [PointerEvent, 'pointerdown'],
      [MouseEvent, 'mousedown'],
      [PointerEvent, 'pointerup'],
      [MouseEvent, 'mouseup'],
      [MouseEvent, 'click'],
    ])
      el.dispatchEvent(new K(t, { bubbles: true, cancelable: true, view: window }));
  };
  function hide(yes) {
    cap.hidden = yes;
    document.documentElement.classList.toggle('dbr-hide', yes);
    document.querySelectorAll('[data-dbr-cap]').forEach((e) => e.removeAttribute('data-dbr-cap'));
    if (yes) capArea()?.setAttribute('data-dbr-cap', '');
  }
  const css = document.createElement('style');
  css.textContent =
    'html.dbr-hide [role="region"][aria-label*="aption" i],html.dbr-hide .a4cQT,html.dbr-hide [data-dbr-cap]{opacity:0!important;pointer-events:none!important}html.dbr-lang [role="listbox"],html.dbr-lang [role="menu"]{opacity:0!important}';
  document.documentElement.append(css);

  const shortcut = () => {
    for (const type of ['keydown', 'keyup'])
      document.body.dispatchEvent(
        new KeyboardEvent(type, { key: 'c', code: 'KeyC', keyCode: 67, which: 67, bubbles: true, cancelable: true }),
      );
  };
  /** Clicks the button; if that does nothing, tries the menu it may have opened, then Meet's own shortcut (C). */
  async function switchCaptions(on) {
    const done = () => capsOn() === on;
    if (done()) return true;
    const b = capButton();
    if (!b) return false;
    b.click();
    if (await until(done, 2000)) return true;
    if (on) {
      const item = [
        ...document.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"],[role="dialog"] button,[role="menu"] button'),
      ].find((e) => /turn on captions|^captions$/i.test((e.getAttribute('aria-label') || e.textContent).trim()));
      if (item) {
        press(item);
        if (await until(done, 2000)) return true;
      }
    }
    if (capsOn() === null) return on; // the button was clicked, but this version of Meet doesn't show its state
    shortcut();
    return !!(await until(done, 2000));
  }
  async function setLanguage() {
    const menu = await until(
      () =>
        [...(capArea()?.querySelectorAll('[role="combobox"],[aria-haspopup="listbox"],[aria-haspopup="menu"]') || [])].find((e) =>
          e.textContent.trim(),
        ),
      2500,
    );
    if (!menu) return null; // cannot see the language, so say so
    const shown = () => {
      const w = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const t = w.currentNode.textContent.trim();
        if (t && !iconText(t)) return t;
      }
      return '';
    };
    if (isLang(shown())) return true;
    document.documentElement.classList.add('dbr-lang');
    try {
      const opts = () => {
        const o = [...document.querySelectorAll('[role="option"],[role="menuitemradio"],li[data-value]')];
        return o.length > 3 ? o : null;
      };
      menu.click();
      let list = await until(opts, 1200);
      if (!list) {
        press(menu);
        list = await until(opts, 1200);
      }
      if (!list) return false;
      let hit = null;
      for (const [code, name] of WANT[target()])
        if ((hit = list.find((o) => code.test(o.getAttribute('data-value') || '') || name.test(o.textContent.trim())))) break;
      if (!hit) return false;
      hit.click();
      if (!(await until(() => isLang(shown()), 1500))) {
        press(hit);
        await wait(800);
      }
      return isLang(shown());
    } finally {
      if (menu.getAttribute('aria-expanded') === 'true')
        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
      await wait(250);
      document.documentElement.classList.remove('dbr-lang');
    }
  }
  async function startCaptions() {
    const run = ++cap.run,
      live = () => watching && run === cap.run;
    cap.status = 'starting';
    if (capsOn() !== true) {
      hide(true); // hide first, so nothing flashes on screen
      let ok = false;
      for (let i = 0; i < 5 && live() && !ok; i++) {
        cap.ours = true;
        ok = await switchCaptions(true);
        if (!ok) await wait(2000);
      }
      if (!live()) return;
      if (!ok) {
        cap.ours = false;
        cap.status = 'failed';
        hide(false);
        return;
      }
      hide(true);
    }
    cap.status = 'on'; // already on before recording: the teacher wants to see them
    cap.langOk = await setLanguage();
    if (live() && cap.hidden) hide(true);
  }
  function stopCaptions() {
    cap.run++;
    if (cap.ours) void switchCaptions(false);
    cap.ours = false;
    cap.status = 'off';
    setTimeout(() => {
      if (!watching) hide(false);
    }, 1500);
  }
  // While captions are hidden, Meet's own button shows and hides them, so the draft never stops.
  document.addEventListener(
    'click',
    (e) => {
      if (!watching || !cap.ours || !e.isTrusted || !capBox()) return;
      const b = capButton();
      if (!b || !b.contains(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      hide(!cap.hidden);
    },
    true,
  );

  // Meet rewrites the last words as it hears more, and drops old text from long speeches. Keep both right.
  function merge(c, text) {
    const old = c.cur;
    c.cur = text;
    if (!old) return;
    const head = text.slice(0, 12),
      i = old.indexOf(text.slice(0, 24));
    if (i > 0) c.base += old.slice(0, i);
    else if (i < 0 && !old.startsWith(head) && text.length < old.length * 0.6) c.base += old.trim() + ' ';
  }
  /** One element per speaker's block of text. */
  function capRows() {
    const box = capBox();
    if (!box) return [];
    const known = [...box.querySelectorAll('.nMcdL')];
    if (known.length) return known;
    const rows = new Set();
    for (const img of box.querySelectorAll('img')) {
      let row = img;
      while (row.parentElement && row.parentElement !== box && row.parentElement.querySelectorAll('img').length === 1)
        row = row.parentElement;
      rows.add(row);
    }
    if (rows.size) return [...rows];
    return [...box.children].filter((e) => leavesOf(e).length > 1);
  }
  function leavesOf(row) {
    const leaves = [];
    const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode.textContent.trim();
      if (t && !iconText(t) && !w.currentNode.parentElement.closest('button,[role="button"]')) leaves.push(t);
    }
    if (leaves.length > 2 && leaves[0].length === 1) leaves.shift(); // the letter shown when someone has no photo
    return leaves;
  }
  function rowParts(row) {
    const leaves = leavesOf(row);
    const name = clean(row.querySelector('.NWpY1d')?.textContent) || clean(leaves[0]);
    const text = row.querySelector('.ygicle')?.textContent || leaves.slice(1).join(' ');
    return { row, name, text: text.replace(/\s+/g, ' ').trim() };
  }
  /** What the page looks like, without anything people said, so a problem can be found without guessing. */
  function diagnose() {
    const b = capButton();
    const box = capBox();
    const shape = (e, depth) =>
      `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().replace(/\s+/g, '.') : ''}` +
      (depth
        ? [...e.children]
            .slice(0, 4)
            .map((k) => `(${shape(k, depth - 1)})`)
            .join('')
        : '');
    return [
      `status=${cap.status} language=${cap.lang}/${cap.langOk} hidden=${cap.hidden}`,
      `button=${b ? `${b.getAttribute('aria-label')} pressed=${b.getAttribute('aria-pressed')}` : 'not found'}`,
      `box=${box ? `${box.getAttribute('aria-label')} rows=${capRows().length}` : 'not found'}`,
      box ? shape(box, 4).slice(0, 700) : '',
      b
        ? ''
        : `icons=${[...new Set([...document.querySelectorAll('i,.google-symbols')].map((e) => e.textContent.trim()).filter(iconText))].slice(0, 40).join(',')}`,
    ].join('\n');
  }
  function readCaptions() {
    const items = [];
    for (const row of capRows()) {
      const { name, text } = rowParts(row);
      if (!name || !text) continue;
      let c = capSeen.get(row);
      if (!c || c.name !== name) {
        c = { id: ++n, name, base: '', cur: '' };
        capSeen.set(row, c);
      }
      if (c.cur !== text) {
        merge(c, text);
        items.push({ id: c.id, name, text: c.base + c.cur });
      }
    }
    return items;
  }

  // ---- a notice in the page when the teacher's voice can't be recorded safely
  let notice = null;
  let unknownFor = 0;
  function micNotice(state) {
    unknownFor = state === 'unknown' ? unknownFor + 1 : 0;
    if (unknownFor > 12 && !notice) {
      notice = document.createElement('div');
      const root = notice.attachShadow({ mode: 'closed' });
      root.innerHTML =
        '<div role="alert" style="position:fixed;left:16px;top:16px;z-index:2147483647;pointer-events:none;max-width:340px;background:#be3328;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:10px 14px;border-radius:8px">Debrief can’t see your mute button, so your voice is not being recorded. Click the Debrief icon to fix this.</div>';
      document.documentElement.append(notice);
    } else if (unknownFor === 0 && notice) {
      notice.remove();
      notice = null;
    }
  }

  const host = location.hostname;
  const site = host === 'meet.google.com' ? meet : host.endsWith('zoom.us') ? zoom : host.startsWith('teams.') ? teams : other;

  // ---- the speaker chosen in the meeting. Its number differs per site, so the recorder matches it by name.
  let speaker = '';
  async function readSpeaker() {
    const id =
      all('audio,video')
        .map((e) => e.sinkId)
        .find((s) => s && s !== 'default') ?? '';
    const devices = id ? await navigator.mediaDevices.enumerateDevices().catch(() => []) : [];
    speaker = devices.find((d) => d.kind === 'audiooutput' && d.deviceId === id)?.label ?? '';
  }
  let looks = 0;

  let timer = null;
  let observer = null;
  let wasIn = false;
  function look() {
    if (!chrome.runtime?.id) return watch(false); // the recorder was updated or removed
    const inCall = site.inCall();
    if (!inCall && !wasIn) return undefined; // not in the class yet, or a frame that isn't the meeting
    if (inCall && !wasIn && site === meet) void startCaptions();
    wasIn = true;
    if (looks++ % 8 === 0) void readSpeaker();
    let seen = site.read();
    if (site !== other && [...seen.active].length === 0) {
      const extra = other.read();
      seen = { ...seen, active: extra.active, people: [...seen.people, ...extra.people] };
    }
    const names = (list) => [...new Set([...list].filter(nameOk))];
    const state = {
      inCall,
      people: names(seen.people),
      active: names(seen.active),
      self: seen.self ?? '',
      muted: muted(),
      complete: seen.complete,
      speaker,
      cap:
        site === meet
          ? { status: cap.status, langOk: cap.langOk, hidden: cap.hidden, diag: looks % 40 === 1 ? diagnose() : undefined }
          : null,
    };
    const captions = site === meet ? readCaptions() : [];
    if (site === meet && inCall && cap.status === 'on' && capsOn() === false) void startCaptions(); // closed by Meet, for example after a reconnect
    chrome.runtime
      .sendMessage({ to: 'rec', type: 'scene', state, page: PAGE, captions })
      .then((r) => watching && micNotice(r?.data?.mic))
      .catch(() => {});
    return undefined;
  }
  function watch(on, lang) {
    if (watching && !on) stopCaptions();
    watching = on;
    micNotice('');
    Object.assign(cap, { lang: lang || cap.lang, langOk: null });
    clearInterval(timer);
    observer?.disconnect();
    timer = observer = null;
    if (!on) return;
    wasIn = false;
    moves.clear();
    captions.clear();
    capSeen.clear();
    observer = new MutationObserver((list) => {
      if (site.tile)
        onMoves(
          site.tile,
          list.filter((m) => m.attributeName === 'class' || m.attributeName === 'style'),
        );
      // The mute button changed: tell the recorder right away, so not even a moment is recorded.
      if (
        list.some(
          (m) =>
            ['data-is-muted', 'aria-label', 'data-state'].includes(m.attributeName) && m.target.matches('button,[role="button"]'),
        )
      )
        look();
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-is-muted', 'aria-label', 'data-state'],
    });
    timer = setInterval(look, 250);
  }
  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === 'watch') watch(m.on, m.lang);
    if (m?.type === 'captions' && watching && cap.status === 'on') hide(!m.show);
  });
  // The page was reloaded in the middle of a recording.
  chrome.runtime
    .sendMessage({ to: 'bg', type: 'watching' })
    .then((r) => r?.data && !timer && watch(true, r.data.lang))
    .catch(() => {});
})();
