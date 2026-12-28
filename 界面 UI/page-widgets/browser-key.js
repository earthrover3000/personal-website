// browser-key.js — THE 🗝️ BUTTON, left of 🔓 Unlock on every page that
// shows values sealed with the browser key (user decisions 2026-11-15;
// born the Death Plan's, ON THE SHELF since 2026-12-18 when the Master
// Plan's Sourcing Methodology took it too — "the lock / password buttons
// should SSOT appear"): set this browser up with the browser key
// (field_cipher's second key, `ENB[v1,…]`), or forget it. Everything
// sealed with that key then opens on its own in this browser.
//
//   · Not set up: "🗝️ Set up browser key" opens the file dialog. A page
//     cannot choose where that opens, so the key FILE's path goes to the
//     clipboard just before it does: Ctrl+L, Ctrl+V, Enter in the dialog
//     opens it (a path, no secret). The file is
//     read here, checked against browser-cipher.json, kept non-extractable
//     in this browser (field-cipher.js `setUpBrowser`), sent nowhere; the
//     page reloads.
//   · Set up: "🗝️ Browser key ✓"; a click asks, in place, whether to
//     forget it on this browser.
//   · On plain http (no Web Crypto) the button goes to the https address,
//     as Unlock does — and after that first click the http page goes
//     there by itself on every visit, so a browser holding the key never
//     sees "Set up" again.
// Clearing this site's data clears the key here too; the button puts it
// back. The key file in the vault is the copy that matters.

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

// The http address's note that this browser keeps the key on https. The
// name is the Death Plan's, where it was born: one note per origin, read
// by every page, so renaming it would forget the hop already made.
const SECURE_NOTE = 'death-plan:browser-key-on-https';
const wentSecure = () => {
  try { return localStorage.getItem(SECURE_NOTE) === '1'; }
  catch (e) { return false; }
};
const rememberSecure = () => {
  try { localStorage.setItem(SECURE_NOTE, '1'); } catch (e) { /* none */ }
};

/** Draw the button in `slot` (its `data-key-path` is the key file's path,
 *  baked at build). `cipher` is field-cipher.js, `label` controls.js's,
 *  `say(text, bad)` the page's message line, `params()` resolves to the
 *  browser key's check file (browser-cipher.json; no secret). */
export async function mountBrowserKey({ slot, cipher, label, say,
                                        params }) {
  const browserParams = params;
  if (!slot) return;
  const keyPath = slot.dataset.keyPath || '';
  const button = (text) => {
    const b = el('button', 'button', text);
    b.type = 'button';
    return b;
  };

  if (!cipher.available()) {
    // To the https address WITHOUT the unlock mark: setting the key up
    // needs no passphrase, so the passphrase form must not open there.
    const secure = cipher.secureHref({ unlock: false });
    // Once this browser has gone that way, it goes there on its own (user
    // 2026-11-15: "when there's a key in the browser, go directly"): the
    // key lives with the https address, which this http page cannot see,
    // so the hop is remembered here instead. Clearing site data forgets it.
    if (wentSecure()) {
      location.replace(secure);
      return;
    }
    const b = button(label('browserKey'));
    b.title = 'No Web Crypto at this address — continues on https';
    b.addEventListener('click', () => {
      rememberSecure();
      location.href = secure;
    });
    slot.replaceChildren(b);
    return;
  }

  const key = await cipher.browserKey(browserParams);
  if (key) {
    const b = button(label('browserKeyOn'));
    b.title = 'This browser holds the browser key';
    b.addEventListener('click', () => {
      const ask = el('span', 'confirm-inline', 'Forget it on this browser? ');
      const yes = el('button', 'linkish', 'Forget');
      const no = el('button', 'linkish', 'Keep');
      yes.type = no.type = 'button';
      yes.addEventListener('click', async () => {
        await cipher.forgetBrowser();
        location.reload();
      });
      no.addEventListener('click', () => slot.replaceChildren(b));
      ask.append(yes, ' · ', no);
      slot.replaceChildren(ask);
    });
    slot.replaceChildren(b);
    return;
  }

  const b = button(label('browserKey'));
  b.title = 'Pick the browser key file from your vault’s keys folder';
  const pick = el('input');
  pick.type = 'file';
  pick.hidden = true;
  // The path goes to the clipboard FIRST, while this page still has the
  // focus — once the dialog opens, the browser refuses a clipboard write
  // from it — and then the dialog opens (the click still counts: a few
  // seconds of it are allowed).
  b.addEventListener('click', async () => {
    if (keyPath) {
      const copy = window.copyText || ((t) => navigator.clipboard
        .writeText(t).then(() => true, () => false));
      if (await copy(keyPath)) {
        say('The key file’s path is on your clipboard: in the dialog '
            + 'press Ctrl+L, Ctrl+V, then Enter.');
      }
    }
    pick.click();
  });
  pick.addEventListener('change', async () => {
    const file = pick.files && pick.files[0];
    pick.value = '';
    if (!file) return;
    try {
      await cipher.setUpBrowser(await file.text(), await browserParams());
      location.reload();
    } catch (e) {
      say(e.message, true);
    }
  });
  slot.replaceChildren(b, pick);
}
