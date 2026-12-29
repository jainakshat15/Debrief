// Runs on the Debrief website: tells its pages that the recorder is installed.
(() => {
  const hello = () => {
    if (!chrome.runtime?.id) return; // replaced by a newer version
    window.postMessage({ source: 'debrief-recorder', version: chrome.runtime.getManifest().version }, location.origin);
  };
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data?.source === 'debrief-site') hello();
  });
  hello();
})();
