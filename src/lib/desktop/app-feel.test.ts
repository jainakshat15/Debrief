// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { appFeelScript } from './app-feel';

const run = () => new Function(appFeelScript)();
const fire = (target: Element, event: Event) => !target.dispatchEvent(event);
const pinch = () => new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true });

describe('appFeelScript', () => {
  afterEach(() => {
    delete window.debriefApp;
    document.documentElement.removeAttribute('data-app');
  });

  // The listeners stay on the window, so the browser case goes first.
  it('leaves a normal browser alone', () => {
    run();
    expect(document.documentElement.hasAttribute('data-app')).toBe(false);
    expect(fire(document.body, pinch())).toBe(false);
  });

  it('stops page zoom and the browser menu inside the app, but not scrolling or menus on text fields', () => {
    window.debriefApp = { version: '1.0.0', os: 'windows', site: '' };
    run();
    document.body.innerHTML = '<button>Save</button><input />';
    const [button, input] = [document.querySelector('button')!, document.querySelector('input')!];
    const menu = () => new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    expect(document.documentElement.hasAttribute('data-app')).toBe(true);
    expect(fire(button, pinch())).toBe(true);
    expect(fire(button, new WheelEvent('wheel', { bubbles: true, cancelable: true }))).toBe(false);
    expect(fire(button, menu())).toBe(true);
    expect(fire(input, menu())).toBe(false);
  });
});
