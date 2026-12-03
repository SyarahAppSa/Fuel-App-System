const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const D = '/home/user/fuel-app/brand-src', P = '/home/user/fuel-app/web/public/brand';
(async () => {
  const br = await chromium.launch(); const p = await br.newPage({ deviceScaleFactor: 1 });
  const mark = 'data:image/svg+xml;base64,' + Buffer.from(fs.readFileSync(D + '/mark.svg')).toString('base64');
  await p.goto('file://' + D + '/render.html');
  for (const [size, out] of [[512, 'icon-512.png'], [192, 'icon-192.png'], [256, 'logo-mark.png']]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent"><img src="${mark}" style="width:${size}px;height:${size}px;display:block"></body></html>`);
    await p.waitForTimeout(150); await p.screenshot({ path: path.join(P, out), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  for (const [cls, out] of [['full', 'logo-full.png'], ['full dark', 'logo-full-dark.png']]) {
    await p.goto('file://' + D + '/render.html'); await p.setViewportSize({ width: 900, height: 300 });
    await p.evaluate(([m, cls]) => { document.body.innerHTML = `<div class="${cls}"><img src="${m}"><div class="t"><b>هجوم</b><span>HOJOOM</span></div></div>`; }, [mark, cls]);
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    const el = await p.$('.full'); await el.screenshot({ path: path.join(P, out), omitBackground: true });
  }
  fs.copyFileSync(D + '/mark.svg', P + '/hojoom-mark.svg');
  await br.close(); console.log('ok');
})();
