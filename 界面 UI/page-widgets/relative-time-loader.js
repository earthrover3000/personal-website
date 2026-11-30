// relative-time-loader.js — relative-time.js for a page that is NOT BUILT
// (user decision 2026-11-30: the Setup Companion's "updated … ago", the
// same words as every other page's). A built page inlines time-ago.js and
// relative-time.js together (index_page read_relative_time_js); a page
// served straight from the vault cannot, so this module imports time-ago's
// functions, sets them where relative-time.js reads them, then loads it.
// Load as <script type="module">; window.relativeTime is there once
// `relativeTimeReady` has fired on window.
import * as words from '../../引擎 Engines/time-ago/time-ago.js';

Object.assign(window, words);
const s = document.createElement('script');
s.src = new URL('relative-time.js', import.meta.url).href;
s.onload = () => window.dispatchEvent(new Event('relativeTimeReady'));
document.head.append(s);
