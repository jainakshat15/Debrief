// Runs in the meeting page while recording. Reads who is there and who is speaking; it never clicks or changes anything.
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
      const region = all('[role="region"][aria-label]').find((e) => /caption/i.test(e.getAttribute('aria-label')));
      const rows = region
        ? all('img', region).map((img) => {
            let row = img;
            while (row.parentElement !== region && all('img', row.parentElement).length === 1) row = row.parentElement;
            const text = row.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
            return { row, name: clean(text[0]), text: text.slice(1).join(' ') };
          })
        : [];
      captionSpeakers(rows).forEach((n) => active.add(n));
      return { people: [...people, ...listed], active, self: this.self, complete: listed.length > 0 };
    },
  };

  const zoom = {
    inCall: () => has('.footer__leave-btn-container,[class*="footer__leave-btn"],button[aria-label="Leave"],button[aria-label="End"]'),
    read() {
      const tileName = (t) => clean(t.querySelector('.video-avatar__avatar-footer span,.video-avatar__avatar-name')?.textContent);
      const active = all(
        '.speaker-active-container__video-frame,.gallery-video-container__video-frame--active,.speaker-bar-container__video-frame--active',
      ).map(tileName);
      const listed = all('.participants-item__display-name').map((e) => clean(e.textContent));
      const self = all('.participants-item__name-section,.participants-li').find((e) => /\((me|host, me|co-host, me)\)/i.test(e.textContent));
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
      const listed = all('[data-tid^="participantsInCall-"]').map((e) => clean((e.getAttribute('aria-label') ?? '').split(',')[0]));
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
  const SPEAKING = '[class*="active-speaker" i],[class*="activespeaker" i],[class*="is-speaking" i],[class*="is-talking" i],[aria-label*="is speaking" i],[aria-label*="is talking" i]';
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

  const host = location.hostname;
  const site = host === 'meet.google.com' ? meet : host.endsWith('zoom.us') ? zoom : host.startsWith('teams.') ? teams : other;

  let timer = null;
  let observer = null;
  let wasIn = false;
  function look() {
    if (!chrome.runtime?.id) return watch(false); // the recorder was updated or removed
    const inCall = site.inCall();
    if (!inCall && !wasIn) return undefined; // not in the class yet, or a frame that isn't the meeting
    wasIn = true;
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
    };
    chrome.runtime.sendMessage({ to: 'rec', type: 'scene', state }).catch(() => {});
    return undefined;
  }
  function watch(on) {
    clearInterval(timer);
    observer?.disconnect();
    timer = observer = null;
    if (!on) return;
    wasIn = false;
    moves.clear();
    captions.clear();
    if (site.tile) {
      observer = new MutationObserver((list) => onMoves(site.tile, list));
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }
    timer = setInterval(look, 250);
  }
  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === 'watch') watch(m.on);
  });
  // The page was reloaded in the middle of a recording.
  chrome.runtime
    .sendMessage({ to: 'bg', type: 'watching' })
    .then((r) => r?.data && !timer && watch(true))
    .catch(() => {});
})();
