import { send } from './shared.js';

/** After installing: ask for the microphone (only a visible page can), then go on with setup on the website. */
const next = async () => {
  await send('bg', 'openSetup');
  window.close();
};
document.getElementById('skip').addEventListener('click', next);
document.getElementById('allow').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    await next();
  } catch (e) {
    const error = document.getElementById('error');
    error.textContent =
      e.name === 'NotFoundError'
        ? 'We couldn’t find a microphone on this computer.'
        : 'Chrome blocked the microphone. Click the icon at the left of the address bar, allow the microphone, then try again.';
    error.hidden = false;
  }
});
