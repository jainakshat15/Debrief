import path from 'node:path';
import { chromium } from 'playwright';

const URLS = ['/teach', '/teach/classes', '/teach/students', '/teach/settings'];
const NO_MOTION =
  '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const inside = (page) =>
  page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/**
 * Compares pages in the app with the same pages in a normal browser window of the same size, pixel by pixel. Not
 * headless: that hides scroll bars and only imitates the display scale, which moves things by a pixel.
 */
export async function compareLook({ page, site, teacher, shots, step }) {
  const size = await inside(page);
  const browser = await chromium.launch({
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
    executablePath: process.env.PW_EXECUTABLE || undefined,
    headless: false,
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: [`--force-device-scale-factor=${size.dpr}`],
  });
  try {
    const context = await browser.newContext({ viewport: null });
    await context.request.post(`${site}/api/auth/sign-in/email`, {
      headers: { origin: site },
      data: teacher,
    });
    const web = await context.newPage();
    const cdp = await context.newCDPSession(web);
    await web.goto(`${site}/teach`);
    // Windows rounds window sizes when the display is scaled, so ask, measure the picture and ask again.
    const { windowId, bounds: ask } = await cdp.send('Browser.getWindowForTarget');
    const target = pngSize(await page.screenshot());
    for (let i = 0; i < 12; i++) {
      const got = pngSize(await web.screenshot());
      const [dx, dy] = [target.width - got.width, target.height - got.height];
      if (!dx && !dy) break;
      ask.width += Math.sign(dx) * Math.ceil(Math.abs(dx) / size.dpr);
      ask.height += Math.sign(dy) * Math.ceil(Math.abs(dy) / size.dpr);
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { width: ask.width, height: ask.height },
      });
      await sleep(500);
    }
    step(`app ${JSON.stringify(size)}, browser ${JSON.stringify(await inside(web))}`);

    for (const url of URLS) {
      const [app, other] = await Promise.all(
        [page, web].map(async (p) => {
          await p.goto(`${site}${url}`, { waitUntil: 'networkidle' });
          await p.addStyleTag({ content: NO_MOTION });
          await p.mouse.move(0, 0);
          await sleep(600);
          const name = `same${url.replaceAll('/', '-')}-${p === page ? 'app' : 'web'}.png`;
          return (await p.screenshot({ path: path.join(shots, name) })).toString('base64');
        }),
      );
      const found = await web.evaluate(difference, [app, other]);
      step(
        `${url}: ${found.pixels === 0 ? 'every pixel is the same as in the browser' : JSON.stringify(found)}`,
      );
    }
  } finally {
    await browser.close();
  }
}

/** Runs in the page: how many pixels differ, by how much at most (of 255), and where. */
async function difference(pictures) {
  const [x, y] = await Promise.all(
    pictures.map(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
      canvas.drawImage(image, 0, 0);
      return canvas.getImageData(0, 0, image.width, image.height);
    }),
  );
  if (x.width !== y.width || x.height !== y.height) return { sizes: [x.width, x.height, y.width, y.height] };
  const out = { pixels: 0, clearly: 0, most: 0, left: x.width, top: x.height, right: 0, bottom: 0 };
  for (let i = 0; i < x.data.length; i += 4) {
    const d = Math.max(...[0, 1, 2].map((c) => Math.abs(x.data[i + c] - y.data[i + c])));
    if (!d) continue;
    const px = (i / 4) % x.width;
    const py = Math.floor(i / 4 / x.width);
    out.pixels++;
    if (d > 32) out.clearly++;
    out.most = Math.max(out.most, d);
    out.left = Math.min(out.left, px);
    out.right = Math.max(out.right, px);
    out.top = Math.min(out.top, py);
    out.bottom = Math.max(out.bottom, py);
  }
  return out;
}
