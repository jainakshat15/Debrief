// Shown for a moment at start, and when there is no internet. Moves on to the website as soon as it answers.
const site = window.debriefApp.site;
const status = document.getElementById('status');
const again = document.getElementById('again');
let timer;

async function open() {
  clearTimeout(timer);
  again.hidden = true;
  try {
    await fetch(`${site}/icon.svg`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    location.replace(`${site}/teach`);
  } catch {
    status.textContent = 'Can’t reach Debrief. Check your internet connection. We keep trying.';
    again.hidden = false;
    timer = setTimeout(open, 5000);
  }
}
again.addEventListener('click', open);
window.addEventListener('online', open);
open();
