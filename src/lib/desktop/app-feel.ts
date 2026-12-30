/**
 * Inline script for <head>. Inside the desktop app it marks <html data-app> before the first paint (globals.css has the
 * matching rules) and turns off the things that give a browser away: zooming the page by pinching or with Ctrl and the
 * wheel, dragging links and pictures around, and the browser's own right-click menu where there is nothing to copy.
 * Ctrl + and Ctrl - still zoom, for people who need bigger text. In a normal browser it does nothing.
 */
export const appFeelScript = `(function(){if(!window.debriefApp)return;document.documentElement.setAttribute("data-app","");var stop=function(e){e.preventDefault()};window.addEventListener("wheel",function(e){if(e.ctrlKey)e.preventDefault()},{passive:false,capture:true});["gesturestart","gesturechange"].forEach(function(n){window.addEventListener(n,stop,{passive:false})});window.addEventListener("dragstart",function(e){var t=e.target;if(t&&t.closest&&t.closest("a,img")&&!t.closest("[draggable=true]"))e.preventDefault()});window.addEventListener("contextmenu",function(e){var t=e.target;if(!t||!t.closest||t.closest("input,textarea,[contenteditable],a,img,video"))return;if(String(window.getSelection()||""))return;e.preventDefault()})})();`;
