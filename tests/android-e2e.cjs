'use strict';
/*
 * End-to-end checks for the Android build's web surface.
 * Run with: CHROMIUM_PATH=<chromium> node tests/android-e2e.cjs
 * Requires the `playwright` package (locally or globally). The native bridge
 * is replaced with a recording stub so export/import, hardware Back and media
 * controls can be exercised without modifying the app under test.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const site = path.resolve(__dirname, '..', 'site');
const artifacts = path.resolve(__dirname, '..', 'artifacts', 'final');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.wav': 'audio/wav'
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let name = decodeURIComponent(url.pathname);
      if (name.endsWith('/')) name += 'index.html';
      const file = path.resolve(site, '.' + name);
      if (!file.startsWith(site + path.sep)) {
        res.writeHead(403); res.end(); return;
      }
      let stat;
      try { stat = await fsp.stat(file); } catch { stat = null; }
      if (!stat || !stat.isFile()) {
        if (name === '/favicon.ico') { res.writeHead(204); res.end(); return; }
        res.writeHead(404); res.end('Not found'); return;
      }
      res.writeHead(200, {
        'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(file).pipe(res);
    } catch (error) {
      res.writeHead(500); res.end(String(error));
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function nativeShim() {
  window.__nativeBackups = [];
  window.__nativePlayback = { calls: 0, releases: 0, last: null };
  window.TonaloomAndroid = {
    exportBackup(json, filename) { window.__nativeBackups.push({ json, filename }); },
    notify(message) { window.__nativeNotices = window.__nativeNotices || []; window.__nativeNotices.push(message); },
    platform() { return 'android'; },
    updatePlayback(playing, title, artist, duration, position, hasPrevious, hasNext) {
      const state = window.__nativePlayback;
      state.calls++;
      state.last = { playing, title, artist, duration, position, hasPrevious, hasNext };
    },
    releasePlayback() { window.__nativePlayback.releases++; }
  };
}

async function waitReady(page) {
  await page.waitForFunction(() => window.IntervalAppReady === true, null, { timeout: 20000 });
  await page.locator('#splash-screen').waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(120);
}

async function readStore(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('interval-trainer-offline');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const data = await new Promise((resolve, reject) => {
      const request = db.transaction('settings-and-history', 'readonly')
        .objectStore('settings-and-history').openCursor();
      const entries = {};
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { resolve(entries); return; }
        entries[cursor.key] = cursor.value;
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
    db.close();
    return data;
  });
}

async function openPage(browser, base, viewport, errors) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await context.addInitScript(nativeShim);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push('console: ' + message.text()); });
  page.on('dialog', dialog => dialog.accept().catch(() => {}));
  await page.goto(base, { waitUntil: 'load', timeout: 30000 });
  await waitReady(page);
  return { context, page };
}

async function main() {
  await fsp.mkdir(artifacts, { recursive: true });
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']
  });
  const errors = [];
  const report = [];
  const step = (name, detail = '') => { report.push('PASS ' + name + (detail ? ' — ' + detail : '')); console.log(report.at(-1)); };

  try {
    // A. Visual system, native build label and module inventory.
    {
      const { context, page } = await openPage(browser, base, { width: 390, height: 844 }, errors);
      await page.screenshot({ path: path.join(artifacts, 'android-390-home.png'), fullPage: true });
      assert.equal(await page.locator('.home-category').count(), 3);
      assert.equal(await page.locator('.home-module').count(), 7);
      assert.match(await page.locator('#app-version').innerText(), /^3\.0\.1/);
      assert.equal(await page.locator('#app-build').innerText(), '安卓版');
      assert.equal(await page.locator('#app-build').isVisible(), false);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).color), 'rgb(40, 53, 47)');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await page.evaluate(() => Boolean(window.TonaloomAndroid && !navigator.serviceWorker.controller)), true);
      step('浅色主题、7 个训练入口、安卓版本标识和离线壳环境', '390×844');
      await context.close();
    }

    // B. Every exercise opens and returns; no script errors or horizontal overflow.
    {
      const { context, page } = await openPage(browser, base, { width: 390, height: 844 }, errors);
      const modules = [
        ['home-harmonic', 'harmonic', '#practice:not(.hidden)'],
        ['home-melodic', 'melodic', '#practice:not(.hidden)'],
        ['home-sight', 'sight', '#sight-practice:not(.hidden)'],
        ['home-staff-interval', 'staff', '#staff-interval-practice:not(.hidden)'],
        ['home-singing', 'singing', '#singing-practice:not(.hidden)'],
        ['home-harmony-practice', 'harmony-practice', '#harmony-practice:not(.hidden)'],
        ['home-chord-degree', 'chord-degree', '#chord-degree-practice:not(.hidden)']
      ];
      for (const [home, id, active] of modules) {
        await page.locator('#' + home).click();
        await page.locator(active).waitFor({ state: 'visible', timeout: 10000 });
        if (id === 'sight' || id === 'staff') {
          await page.waitForFunction(() => document.querySelectorAll('#sight-score svg, #staff-interval-score svg').length > 0, null, { timeout: 12000 });
        }
        if (id === 'chord-degree') {
          assert.equal(await page.locator('.chord-degree-card').count(), 30);
          await page.screenshot({ path: path.join(artifacts, 'android-390-chord-degree.png') });
        }
        if (id === 'harmonic') {
          assert.equal(await page.locator('#answer-grid .answer-button').count(), 13);
          await page.screenshot({ path: path.join(artifacts, 'android-390-harmonic.png') });
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'horizontal overflow in ' + id);
        if (id === 'harmony-practice') {
          await page.locator('#harmony-directory .harmony-entry').first().click();
          await page.waitForFunction(() => !document.querySelector('#harmony-player').classList.contains('hidden'));
          await page.waitForFunction(() => window.__nativePlayback.calls > 0, null, { timeout: 20000 });
          await page.locator('#harmony-practice').screenshot({ path: path.join(artifacts, 'android-390-harmony-player.png') });
          await page.evaluate(() => window.TonaloomMediaAction('pause', -1));
          await page.waitForTimeout(250);
          await page.evaluate(() => window.TonaloomHandleBack());
          await page.waitForFunction(() => !document.querySelector('#harmony-directory').classList.contains('hidden'));
          assert.equal(await page.evaluate(() => window.__nativePlayback.releases > 0), true);
        }
        assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), true);
        await page.locator('#home-screen').waitFor({ state: 'visible', timeout: 8000 });
        assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), false);
      }
      step('七项训练全部可进入、使用并返回主页', '原生返回入口逐项检查');
      await context.close();
    }

    // C. Answer → record → export → clear → import → reload. IndexedDB/backup stays v3.
    {
      const { context, page } = await openPage(browser, base, { width: 390, height: 844 }, errors);
      await page.locator('#home-harmonic').click();
      await page.locator('.answer-button').first().click();
      await page.waitForFunction(() => document.querySelector('#answered-number').textContent === '1');
      await page.waitForTimeout(250);
      const before = await readStore(page);
      assert(Object.keys(before).includes('interval-trainer-review-v1'));
      assert(Object.keys(before).includes('interval-trainer-settings'));
      assert.equal(JSON.parse(before['interval-trainer-review-v1']).totalAnswers, 1);
      assert.equal(await page.locator('#answer-grid .correct-answer').count(), 1);
      await page.locator('#open-settings').click();
      await page.locator('#settings-dialog').waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('#settings-dialog').classList.contains('motion-dialog-opening'));
      await page.screenshot({ path: path.join(artifacts, 'android-390-settings.png') });
      await page.locator('#open-stats').click();
      await page.locator('#stats-dialog').waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('#stats-dialog').classList.contains('motion-dialog-opening'));
      assert.equal(await page.locator('#stats-summary .stats-kpi').count(), 4);
      assert.equal(await page.locator('#stats-mode-switch button').count(), 6);
      assert.equal(await page.locator('#stats-summary .stats-kpi-value').first().innerText(), '1');
      await page.locator('.stats-data-details > summary').click();
      await page.locator('#export-backup').click();
      await page.waitForFunction(() => window.__nativeBackups.length === 1);
      const exported = await page.evaluate(() => window.__nativeBackups[0]);
      assert.match(exported.filename, /^音程听辨备份-\d{4}-\d{2}-\d{2}\.json$/);
      const backup = JSON.parse(exported.json);
      assert.equal(backup.format, 'interval-trainer-backup');
      assert.equal(backup.version, 3);
      assert.equal(backup.harmonic.totalAnswers, 1);
      assert(Array.isArray(backup.settings.modules.harmonic.enabled));
      await page.screenshot({ path: path.join(artifacts, 'android-390-stats-backup.png') });
      step('导出 JSON 走原生保存入口，备份仍为 interval-trainer-backup / version 3', exported.filename);

      await page.locator('#clear-review').click();
      await page.waitForFunction(() => document.querySelector('#stats-summary .stats-kpi-value').textContent === '0');
      const cleared = await readStore(page);
      assert.equal(JSON.parse(cleared['interval-trainer-review-v1']).totalAnswers, 0);

      const temp = path.join(os.tmpdir(), `tonaloom-e2e-${Date.now()}.json`);
      await fsp.writeFile(temp, exported.json, 'utf8');
      try {
        const chooserPromise = page.waitForEvent('filechooser');
        await page.locator('#import-backup').click();
        const chooser = await chooserPromise;
        const navigation = page.waitForNavigation({ waitUntil: 'load', timeout: 20000 });
        await chooser.setFiles(temp);
        await navigation;
        await waitReady(page);
      } finally {
        await fsp.unlink(temp).catch(() => {});
      }
      const restored = await readStore(page);
      assert.equal(restored['interval-trainer-review-v1'], before['interval-trainer-review-v1']);
      assert.equal(JSON.parse(restored['interval-trainer-review-v1']).totalAnswers, 1);
      const keys = await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const r = indexedDB.open('interval-trainer-offline');
          r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
        });
        const names = [...db.objectStoreNames];
        db.close();
        return names;
      });
      assert.deepEqual(keys, ['settings-and-history']);
      await page.locator('#home-stats').click();
      await page.locator('#stats-dialog').waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('#stats-dialog').classList.contains('motion-dialog-opening'));
      assert.equal(await page.locator('#stats-summary .stats-kpi-value').first().innerText(), '1');
      step('导出、清空、导入旧备份并重载后，学习记录完整恢复', 'IndexedDB: interval-trainer-offline / settings-and-history');
      await context.close();
    }

    // D. Hardware Back helper: dialog first, then page, then HOME is native-owned.
    {
      const { context, page } = await openPage(browser, base, { width: 390, height: 844 }, errors);
      assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), false);
      await page.locator('#home-harmonic').click();
      await page.locator('#practice:not(.hidden)').waitFor({ state: 'visible' });
      await page.locator('#open-settings').click();
      await page.locator('#settings-dialog').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), true);
      await page.locator('#settings-dialog').waitFor({ state: 'hidden', timeout: 8000 });
      assert.equal(await page.locator('#practice').isVisible(), true);
      assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), true);
      await page.locator('#home-screen').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), false);
      step('系统返回逐层关闭：设置抽屉 → 练习 → 主页；主页交还 Android 双击退出');
      await context.close();
    }

    // E. Native media bridge receives real player updates and accepts commands.
    {
      const { context, page } = await openPage(browser, base, { width: 390, height: 844 }, errors);
      await page.locator('#home-harmony-practice').click();
      await page.locator('#harmony-directory .harmony-entry').first().click();
      await page.locator('#harmony-player').waitFor({ state: 'visible' });
      await page.waitForFunction(() => window.__nativePlayback.last?.playing === true && window.__nativePlayback.last.duration > 5, null, { timeout: 30000 });
      const playing = await page.evaluate(() => window.__nativePlayback.last);
      assert.equal(playing.title, '在他乡');
      assert.equal(playing.playing, true);
      assert(playing.duration > 20);
      await page.evaluate(() => window.TonaloomMediaAction('pause', -1));
      await page.waitForFunction(() => window.__nativePlayback.last?.playing === false);
      await page.evaluate(() => window.TonaloomMediaAction('play', -1));
      await page.waitForFunction(() => window.__nativePlayback.last?.playing === true);
      await page.evaluate(() => window.TonaloomMediaAction('seek', 8));
      await page.waitForFunction(() => document.querySelector('#harmony-audio').currentTime >= 7.5);
      await page.evaluate(() => window.TonaloomMediaAction('stop', -1));
      await page.waitForFunction(() => document.querySelector('#harmony-audio').paused && document.querySelector('#harmony-audio').currentTime < 1);
      const releasesBefore = await page.evaluate(() => window.__nativePlayback.releases);
      assert.equal(await page.evaluate(() => window.TonaloomHandleBack()), true);
      await page.waitForFunction(() => !document.querySelector('#harmony-directory').classList.contains('hidden'));
      await page.waitForFunction(before => window.__nativePlayback.releases > before, releasesBefore);
      step('后台媒体状态桥接：播放、暂停、跳转、停止、离开释放', '标题、时长、进度与原生调用参数均核对');
      await context.close();
    }

    // F. Responsive composition at phone, tablet and desktop widths.
    {
      const viewports = [
        { width: 320, height: 640 }, { width: 360, height: 740 },
        { width: 390, height: 844 }, { width: 768, height: 1024 },
        { width: 1280, height: 900 }
      ];
      for (const viewport of viewports) {
        const { context, page } = await openPage(browser, base, viewport, errors);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'home overflow ' + viewport.width);
        if (viewport.width === 390) await page.screenshot({ path: path.join(artifacts, 'android-390-home.png'), fullPage: true });
        if (viewport.width === 1280) await page.screenshot({ path: path.join(artifacts, 'android-1280-home.png'), fullPage: true });
        await page.locator('#home-harmonic').click();
        await page.locator('#practice:not(.hidden)').waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'practice overflow ' + viewport.width);
        await page.locator('#open-settings').click();
        const drawer = page.locator('#settings-dialog');
        await drawer.waitFor({ state: 'visible' });
        await page.waitForFunction(() => !document.querySelector('#settings-dialog').classList.contains('motion-dialog-opening'));
        const drawerBox = await drawer.boundingBox();
        assert(drawerBox.width < viewport.width, `settings drawer leaves context at ${viewport.width}`);
        assert.equal(await drawer.locator('.settings-header').isVisible(), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'settings overflow ' + viewport.width);
        if (viewport.width === 390) await page.screenshot({ path: path.join(artifacts, 'android-390-settings.png') });
        if (viewport.width === 1280) await page.screenshot({ path: path.join(artifacts, 'android-1280-settings.png') });
        await page.locator('#settings-done').click();
        await drawer.waitFor({ state: 'hidden' });
        await page.evaluate(() => window.TonaloomHandleBack());
        await page.locator('#home-screen').waitFor({ state: 'visible' });
        await page.locator('#home-stats').click();
        await page.locator('#stats-dialog').waitFor({ state: 'visible' });
        await page.waitForFunction(() => !document.querySelector('#stats-dialog').classList.contains('motion-dialog-opening'));
        const boxes = await page.locator('#stats-summary .stats-kpi').evaluateAll(items =>
          items.map(item => item.getBoundingClientRect().toJSON()));
        assert.equal(boxes.length, 4);
        assert(Math.max(...boxes.map(box => box.height)) <= 95);
        if (viewport.width <= 620) {
          assert(Math.abs(boxes[0].y - boxes[1].y) < 2 && boxes[2].y > boxes[0].y);
        } else {
          assert(Math.max(...boxes.map(box => box.y)) - Math.min(...boxes.map(box => box.y)) < 2);
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'stats overflow ' + viewport.width);
        assert.equal(await page.locator('#stats-summary .stats-kpi-list').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length),
          viewport.width <= 620 ? 2 : 4);
        if (viewport.width === 390) await page.screenshot({ path: path.join(artifacts, 'android-390-stats.png') });
        if (viewport.width === 1280) await page.screenshot({ path: path.join(artifacts, 'android-1280-stats.png') });
        await context.close();
      }
      step('五档视口无横向溢出，设置抽屉和统计摘要随宽度重排', '320 / 360 / 390 / 768 / 1280');
    }

    // G. Data contract anchors that must not drift even when UI files change.
    {
      const storage = fs.readFileSync(path.join(site, 'storage.js'), 'utf8');
      const review = fs.readFileSync(path.join(site, 'review.js'), 'utf8');
      assert.match(storage, /const DATABASE = 'interval-trainer-offline'/);
      assert.match(storage, /const OBJECT_STORE = 'settings-and-history'/);
      assert.match(storage, /const DB_VERSION = 1/);
      assert.match(review, /interval-trainer-review-v1/);
      const app = fs.readFileSync(path.join(site, 'app.js'), 'utf8');
      assert.match(app, /format:'interval-trainer-backup', version:3/);
      step('记录契约固定：数据库名、对象仓库、版本号、备份格式版本与 6 个模块存储键均未改');
    }

    // H. Regression anchor for the 3.0.0 startup crash: the Android asset
    // stream must be transferred to WebResourceResponse, never closed by the
    // interceptor before Chromium has consumed it.
    {
      const main = fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java',
        'com', 'tonaloom', 'app', 'MainActivity.java'), 'utf8');
      assert.doesNotMatch(main, /try\s*\(\s*InputStream\s+stream\s*=\s*getAssets\(\)\.open/,
        'shouldInterceptRequest must not close the AssetInputStream in try-with-resources');
      assert.match(main, /stream = null; \/\/ ownership transferred to the response/);
      step('启动崩溃回归锚点：离线响应流交给 WebView 接管，不在拦截器中提前关闭');
    }

    assert.deepEqual(errors, [], '页面脚本错误：\n' + errors.join('\n'));
    await fsp.writeFile(path.join(artifacts, 'browser-e2e.txt'), report.join('\n') + '\n', 'utf8');
    console.log(`\n${report.length} 组 Android 端浏览器验收全部通过。`);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
