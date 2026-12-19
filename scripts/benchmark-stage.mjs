// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
const { chromium } = await import(
    process.env.SINGROOM_PLAYWRIGHT
        ? pathToFileURL(process.env.SINGROOM_PLAYWRIGHT).href
        : 'playwright'
);

const dir = process.env.SINGROOM_BENCH_ROOT || fileURLToPath(new URL('../', import.meta.url)),
    temp = await mkdtemp(join(tmpdir(), 'singroom-stage-'));
if (process.argv.includes('--ai') && process.env.SINGROOM_BENCH_MODEL) {
    const destination = join(temp, 'UserData', 'models', 'ai-scoring');
    await mkdir(destination, { recursive: true });
    for (const file of ['model.ckpt', 'metadata.json']) {
        await copyFile(join(process.env.SINGROOM_BENCH_MODEL, file), join(destination, file));
    }
}
const stub = createServer().listen(0, '127.0.0.1');
await once(stub, 'listening');
const port = stub.address().port;
await new Promise((done) => stub.close(done));
const base = `http://127.0.0.1:${port}`;
function testWave(duration) {
    const rate = 16000,
        count = rate * duration,
        wave = Buffer.alloc(44 + count * 2);
    wave.write('RIFF');
    wave.writeUInt32LE(wave.length - 8, 4);
    wave.write('WAVEfmt ', 8);
    wave.writeUInt32LE(16, 16);
    wave.writeUInt16LE(1, 20);
    wave.writeUInt16LE(1, 22);
    wave.writeUInt32LE(rate, 24);
    wave.writeUInt32LE(rate * 2, 28);
    wave.writeUInt16LE(2, 32);
    wave.writeUInt16LE(16, 34);
    wave.write('data', 36);
    wave.writeUInt32LE(count * 2, 40);
    for (let i = 0; i < count; i++)
        wave.writeInt16LE(Math.round(1500 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + 2 * i);
    return wave;
}
const lan = process.argv.includes('--lan');
const migrationMode = process.argv.find((a) => a.startsWith('--migration='));
const replay = Boolean(migrationMode) || process.argv.includes('--editor-replay');
let migration;
if (migrationMode) {
    const layout = migrationMode.split('=')[1];
    assert.ok(['split', 'inline', 'portable'].includes(layout));
    const { migrateFixture } = await import('./migration-fixture.mjs');
    migration = await migrateFixture(
        dir,
        temp,
        port,
        layout,
        testWave(6),
    );
}
const node = migration
    ? migration.start()
    : spawn(process.execPath, ['server.mjs'], {
          cwd: dir,
          windowsHide: true,
          env: {
              ...process.env,
              SINGROOM_USER_DATA: join(temp, 'UserData'),
              SINGROOM_PORT: `${port}`,
              SINGROOM_AUTO_EXIT: '0',
              SINGROOM_LOCAL_ONLY: lan ? '0' : '1',
          },
      });
const stopped = once(node, 'exit');
const headers = { Origin: base, 'Content-Type': 'application/json' };
const post = (url, value) =>
    fetch(`${base}${url}`, { method: 'POST', headers, body: JSON.stringify(value) });
const read = async () => (await fetch(base + '/api/library')).json();

const wait = async (predicate, label) => {
    for (let i = 0; i < 55; i++) {
        if (await predicate()) return;
        await new Promise((r) => setTimeout(r, 150));
    }
    throw Error(label);
};
async function verifyStandby(page, song) {
    const ffmpeg = process.env.SINGROOM_FFMPEG || 'ffmpeg';
    const clips = [];
    for (const sound of [false, true]) {
        const name = sound ? 'voice.webm' : 'silent.webm';
        const path = join(temp, name);
        execFileSync(
            ffmpeg,
            [
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=white:size=320x180:rate=15',
                ...(sound ? ['-f', 'lavfi', '-i', 'sine=frequency=440', '-c:a', 'libopus'] : []),
                '-c:v',
                'libvpx',
                '-t',
                sound ? '1.8' : '0.8',
                path,
            ],
            { windowsHide: true },
        );
        clips.push({ url: '/' + name, name });
        await page.route('**/' + name, (route) =>
            route.fulfill({ path, contentType: 'video/webm' }),
        );
    }
    await page.route('**/api/standby-videos', (route) => route.fulfill({ json: clips }));
    await page.addInitScript(() => {
        window.tracks = [];
        const original = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (this instanceof HTMLAudioElement && !window.tracks.includes(this))
                window.tracks.push(this);
            return original.call(this);
        };
    });
    const settings = (await read()).settings;
    const result = await post('/api/change', {
        action: 'settings',
        settings: { ...settings, standbyBgms: [{ url: song.url, volume: 0.5 }], bgmVolume: 0.4,
            standbyVideos: { '/silent.webm': { fit: 'contain' }, '/voice.webm': { fit: 'width' } } },
    });
    assert.equal(result.status, 200);
    await page.goto(base);
    for (const sound of [false, true, false]) {
        await page.waitForFunction(
            (sound) => {
                const v = document.querySelector('#standbyVideo');
                const bgm = window.tracks[0];
                return (
                    v.currentSrc.endsWith(sound ? 'voice.webm' : 'silent.webm') &&
                    !v.paused &&
                    v.dataset.fit === (sound ? 'width' : 'contain') &&
                    v.currentTime > 0.2 &&
                    bgm &&
                    bgm.paused === sound &&
                    Math.abs(bgm.volume - 0.2) < 0.001
                );
            },
            sound,
            { timeout: 5500 },
        );
    }
    await page.evaluate(async () => {
        const { renderRolling } = await import('/rolling-lyrics.js');
        const root = document.querySelector('#rollingLyrics');
        root.hidden = false;
        renderRolling(
            root,
            [
                {
                    start: 0,
                    end: 3,
                    text: '未来へ進もう',
                    ruby: [{ text: '未来', reading: 'みらい' }, { text: 'へ進もう' }],
                },
                { start: 3, end: 5, text: '明日の空へ', chorus: true },
            ],
            1.5,
        );
    });
    assert.ok(
        await page
            .locator('#rollingLyrics .rolling-line')
            .first()
            .evaluate(
                (el) => getComputedStyle(el, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)',
            ),
    );
    assert.ok(await page.isVisible('#rollingLyrics rt'));
    assert.equal(
        await page
            .locator('#rollingLyrics .rolling-line')
            .last()
            .evaluate((el) => getComputedStyle(el, '::before').content),
        'none',
    );
    if (process.env.SINGROOM_STAGE_SCREENSHOT)
        await page.locator('#stage').screenshot({ path: process.env.SINGROOM_STAGE_SCREENSHOT });
    await page.evaluate(async (id) => {
        const { channel } = await import('/shared.js');
        channel.onmessage({ data: { type: 'command', cmd: 'queue', value: { songId: id } } });
    }, song.id);
    await page.waitForSelector('#lineupCard');
    assert.ok(
        await page.evaluate(
            () => document.querySelector('#standbyVideo').paused && window.tracks[0].paused,
        ),
    );
    await page.evaluate(async () => {
        const { channel } = await import('/shared.js');
        await channel.onmessage({ data: { type: 'command', cmd: 'stop' } });
    });
    await page.waitForFunction(
        () => {
            const video = document.querySelector('#standbyVideo');
            return (
                !video.hidden &&
                !video.paused &&
                !window.tracks[0].paused &&
                document.querySelector('#lineupCard').hidden
            );
        },
        null,
        { timeout: 5500 },
    );
    console.log('Standby checks passed');
}

async function verifyScreens(page, song) {
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.setDefaultTimeout(7000);
    let unblock;
    const loading = new Promise(resolve => { unblock = resolve; });
    const delay = async route => {
        await loading;
        await route.continue();
    };
    await page.route('**/api/library', delay);
    await page.goto(base, { waitUntil: 'commit' });
    try {
        await page.waitForSelector('#bootScreen:visible');
        assert.ok(await page.isHidden('.display-toolbar'));
        assert.doesNotMatch(await page.locator('body').textContent(), /PRIVATE SESSION/);
    } finally {
        unblock();
    }
    await page.waitForSelector('#idle:visible');
    await page.unroute('**/api/library', delay);
    assert.ok(await page.isHidden('#bootScreen'));
    const stage = page.locator('#stage');
    const shot = async name => {
        if (process.env.SINGROOM_SCREEN_DIR)
            await stage.screenshot({path:join(process.env.SINGROOM_SCREEN_DIR,'screen-'+name+'.png')});
    };
    await shot('idle');
    await page.evaluate(async()=>{
        const { stageResults,stageLoading }=await import('/stage-view.js');
        const { animateResults }=await import('/results.js');
        document.querySelector('#idle').hidden=true;
        const board=document.querySelector('#stageResult');
        board.hidden=false;
        const data={title:'夜の街を抜けて空を見上げる',artist:'テスト歌手',notes:[{midi:52},{midi:74}]};
        window.testBoard=count=>{
            if (count === -1) {
                board.innerHTML = stageResults(data, '通常採点', [
                    { mic: 1, result: { valid: false, message: '採点できる歌声が不足しています。' } },
                ], 0);
                return;
            }
            const entries=Array.from({length:count},(_,i)=>({mic:i+1,result:{
                valid:true,score:87.42+i,range:[48,73],accuracy:95,expression:72,stability:89,
                rhythm:82,longTone:i===2?null:76,scoops:3,turns:5,falls:4,vibratos:[],
                comment:'サビのリズムが安定しています。語尾を少し長く伸ばしてみましょう。',
                aiBonus:{base:86.42+i,applied:1},
            }}));
            board.innerHTML=count ? stageResults(data,'AI採点',entries,0) : stageLoading(data,4);
            if(count) animateResults(board);
        };
    });
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const [width,height] of [[1280,800],[960,540],[1920,1080]]) {
        await page.setViewportSize({width,height});
        for(const count of [-1,0,1,2,4]) {
            await page.evaluate(n=>window.testBoard(n),count);
            if (width===1280) await shot(String(count));
            const report=await page.evaluate(()=>{
                const root=document.querySelector('#stageResult');
                const box=root.getBoundingClientRect();
                return [...root.querySelectorAll('.show-card,.show-total,.show-footer,.show-range,.show-tip,.show-skills,.ai-wait,.radar')].filter(el=>{
                    const r=el.getBoundingClientRect();
                    return r.bottom>box.bottom+1||r.left<box.left-1||r.right>box.right+1||r.top<box.top-1;
                }).map(el=>el.getAttribute('class'));
            });
            assert.deepEqual(report,[],JSON.stringify({width,count,report}));
            assert.equal(await stage.locator('[data-score]').count(), Math.max(0, count));
        }
    }
    assert.deepEqual(errors,[]);
    console.log('Stage layout checks passed');
}
async function verifyRoomTools(page, song) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(6500);
    const shot = async name => {
        if (process.env.SINGROOM_SCREEN_DIR)
            await page.screenshot({path:join(process.env.SINGROOM_SCREEN_DIR, name + '.png')});
    };
    const readRoom = async () => (await fetch(base + '/api/library')).json();
    const open = key => page.click('#roomBar [data-do='+key+']');
    await page.goto(base+'/?touch=1');
    await open('users');
    await page.click('[data-do=personEdit]');
    await page.fill('#personForm [name=name]', 'Test singer');
    await page.check('#personForm [name=guide]');
    await page.click('#personForm .primary');
    await page.getByText('Test singer',{exact:true}).click();
    const id = (await readRoom()).users.find(u=>u.name==='Test singer').id;
    await page.click('[data-value=favorites]');
    await open('home');
    await page.click('[data-do=song]');
    await post('/api/change', { action: 'song', song: {
        ...song, lyricMode: 'custom',
        cues: [{ start: 1, end: 3, text: '試験歌詞' }],
    } });
    await page.reload();
    await page.click('[data-do=song]');
    await page.click('[data-do=preview]');
    await page.waitForFunction(()=>document.querySelector('#clip')?.readyState>=1);
    assert.equal(await page.locator('#confirm[open]').count(), 0);
    assert.ok(await page.isVisible('.media-controls'));
    assert.equal(await page.locator('#clip').evaluate(media => media.controls), false);
    await shot('opening315');
    await page.click('#page [data-do=back]');
    await page.click('.songLinks [data-do=lyrics]');
    assert.match(await page.locator('.reader-lyrics').innerText(), /試験歌詞/);
    await shot('lyrics315');
    await page.click('#page [data-do=back]');
    await page.click('[data-do=favorite]');
    await page.click('[data-do=star]');
    await page.waitForFunction(async () => (await (await fetch('/api/library')).json()).users.some(u=>u.favorites?.length));
    await page.reload();
    await open('users');
    await page.click('[data-do=profile][data-value=guest]');
    assert.equal(await page.locator('.identity [data-do=back]').count(), 0);
    assert.ok(await page.isVisible('.profile-heading [data-do=back]'));
    assert.equal(await page.locator('[data-value=favorites]').count(),0);
    await page.click('[data-do=back]');
    await page.getByText('Test singer',{exact:true}).click();
    await page.click('[data-value=favorites]');
    await page.waitForSelector('#rows [data-do=song]');
    await shot('profile312');
    await page.click('#rows [data-do=song]');
    await page.click('[data-do=back]');
    assert.equal(await page.locator('.browse .active').getAttribute('data-value'),'favorites');
    const alternate = { ...song, id: 'alternate', title: 'Live fixture' };
    const saveVersion = await post('/api/change', { action: 'song', song: alternate });
    assert.ok(saveVersion.ok);
    await page.goto(base + '/?touch=1&view=song&song=' + encodeURIComponent(song.id));
    await page.click('[data-do=versionLink]');
    await page.selectOption('#versionSong', alternate.id);
    await page.fill('#newVersionLabel', 'Live');
    await page.click('[data-do=apply]');
    await page.locator('.songLinks [data-value=alternate]').waitFor();
    await page.locator('.songLinks [data-value=alternate]').click();
    await page.locator('.songLinks [data-value="' + song.id + '"]').waitFor();
    await page.route('**/api/ai-scoring/status', route =>
        route.fulfill({ json: { installed: false, ready: false } }));
    await open('scoring');
    await page.click('[data-do=mode][data-value=ai]');
    await page.waitForFunction(()=>document.querySelector('#modelState')?.textContent.includes('セットアップ'));
    await shot('score312');
    assert.equal(await page.getAttribute('.explain .primary','aria-disabled'),'true');
    await page.click('[data-do=modelTools]');
    await page.click('[data-do=cancel]');
    await page.click('[data-do=mode][data-value=normal]');
    if (await page.isVisible('.modes .danger')) await page.click('.modes .danger');
    await page.waitForSelector('.explain .primary[aria-disabled=false]');
    await page.click('.explain .primary');
    await page.waitForSelector('.modes .danger');
    assert.equal((await readRoom()).settings.scoring,true);
    await open('remote');
    await page.click('[data-do=fineTune]');
    assert.equal(await page.locator('#offsets button:disabled').count(),6);
    await page.click('[data-do=cancel]');
    await open('more');
    await page.click('a[href*="touch=studio"]');
    await page.waitForSelector('#settingsDialog[open]');
    await shot('studio312');
    const search = '.studio-rail input[type=search]';
    await page.fill(search,'遅延');
    await page.press(search,'Enter');
    await page.waitForSelector('#micTestIndex');
    await shot('mic312');
    await page.fill(search,'');
    for (const width of [1280,768,375]) {
        await page.setViewportSize({width,height:800});
        for(const b of await page.locator('.studio-rail button').all()) {
            await b.click();
            const excess = await page.evaluate(()=> {
                const el=document.querySelector('.settings-content');
                return el.scrollWidth-el.clientWidth;
            });
            assert.ok(excess<=2, [width,await b.innerText(),excess].join(' '));
        }
    }
    await page.setViewportSize({width:1280,height:800});
    await page.fill(search,'ノイズ除去');
    await page.press(search,'Enter');
    const initial=await page.isChecked('#noiseSuppression');
    await page.click('#noiseSuppression');
    // A change on the playback PC must survive an unrelated controller save.
    await post('/api/change',{action:'settings',settings:{output:'external-output',mics:['external-input','off','off','off'],volume:0.37,lyricSize:4.7}});
    await page.click('#saveSettings');
    await page.waitForSelector('#roomBar [data-do=users]');
    const stored=(await readRoom()).settings;
    assert.equal(stored.volume,0.37);
    assert.equal(stored.lyricSize,4.7);
    assert.equal(stored.output,'external-output');
    assert.equal(stored.mics[0],'external-input');
    assert.equal((await readRoom()).settings.noiseSuppression,!initial);
    await open('more');
    await page.click('a[href*="touch=studio"]');
    await page.waitForSelector('#saveSettings');
    await page.evaluate(() => {
        document.querySelector('#volume').value = '0.9';
        document.querySelector('#resultSeconds').value = '45';
    });
    await post('/api/change',{action:'settings',settings:{volume:0.22}});
    await page.click('#saveSettings');
    await page.click('[data-choice=cancel]');
    assert.equal(await page.inputValue('#volume'),'0.9');
    assert.equal((await readRoom()).settings.volume,0.22);
    await page.click('#saveSettings');
    await page.click('[data-choice=remote]');
    await page.waitForSelector('#roomBar [data-do=users]');
    const merged = (await readRoom()).settings;
    assert.equal(merged.volume,0.22);
    assert.equal(merged.resultSeconds,45);
    const stale = await post('/api/change', {
        action: 'settings', settings: { volume: 0.8, resultSeconds: 90 },
        expectedSettings: { volume: 0.37, resultSeconds: 45 },
    });
    assert.equal(stale.status, 409);
    assert.equal((await readRoom()).settings.resultSeconds, 45);
    await open('more');
    await page.click('a[href*="touch=studio"]');
    await page.waitForSelector('#settingsDialog[open]');
    await page.evaluate(() => {
        document.querySelector('#volume').value = '0.77';
    });
    await post('/api/change', { action: 'settings', settings: { volume: 0.14 } });
    await page.click('#saveSettings');
    await page.click('[data-choice=mine]');
    await page.waitForSelector('#roomBar [data-do=users]');
    assert.equal((await readRoom()).settings.volume, 0.77);
    await page.goto(base + '/?touch=studio');
    await page.waitForSelector('#settingsDialog[open]');
    const find = async name => {
        await page.fill('.studio-rail input[type=search]', name);
        await page.press('.studio-rail input[type=search]', 'Enter');
    };
    await find('フォント');
    await page.click('#detectFonts');
    await page.waitForFunction(() => document.querySelector('#lyricFont').options.length > 6);
    assert.match(await page.innerText('#fontStatus'), /件/);
    assert.ok(await page.locator('#windowFont option').count() > 4);
    await page.selectOption('#windowFont', 'custom');
    await page.fill('#customWindowFont', 'Missing SINGROOM test font');
    assert.match(await page.locator('#windowFontPreview').evaluate(preview =>
        getComputedStyle(preview).fontFamily), /Missing SINGROOM test font.*system-ui/);
    await page.click('#saveSettings');
    await page.waitForSelector('#roomBar [data-do=users]');
    assert.equal((await readRoom()).settings.windowFont, 'Missing SINGROOM test font');
    assert.match(await page.locator('#roomBar').evaluate(bar =>
        getComputedStyle(bar).fontFamily), /Missing SINGROOM test font.*system-ui/);
    await page.goto(base);
    assert.match(await page.locator('#settings').evaluate(button =>
        getComputedStyle(button).fontFamily), /Missing SINGROOM test font.*system-ui/);
    const invalidFont = await post('/api/change', { action: 'settings', settings: { windowFont: ['Verdana'] } });
    assert.equal(invalidFont.status, 400);
    await post('/api/change', { action: 'settings', settings: { language: 'en', windowFont: 'Meiryo' } });
    assert.equal((await readRoom()).settings.windowFont, '');
    await post('/api/change', { action: 'settings', settings: { language: 'ja' } });
    await page.goto(base + '/?touch=studio');
    await page.waitForSelector('#settingsDialog[open]');

    await page.route('**/api/standby-videos', route => route.fulfill({
        json: [{ url: '/standby-videos/portrait.webm', name: 'portrait.webm' }],
    }));
    await page.reload();
    await page.waitForSelector('#settingsDialog[open]');
    const standbyIndex = await page.locator('#standbyAssetList').evaluate(list =>
        Array.from(document.querySelectorAll('.settings-content > .settings-section'))
            .indexOf(list.closest('.settings-section')));
    await page.locator('.studio-rail button').nth(standbyIndex).click();
    await page.locator('.standby-asset select').selectOption('height');
    await page.click('#settingsDialog .menu-back');
    await page.click('#menuConfirmSave');
    await page.waitForSelector('#roomBar [data-do=users]');
    assert.equal((await readRoom()).settings.standbyVideos['/standby-videos/portrait.webm'].fit, 'height');
    await open('users');
    await page.getByText('Test singer',{exact:true}).click();
    await page.click('[data-do=personEdit]');
    await page.click('[data-do=erasePerson]');
    await page.click('[data-do=apply]');
    await page.waitForSelector('.people-grid');
    assert.ok(!(await readRoom()).users.some(u=>u.id===id));
    assert.deepEqual(errors,[]);
    console.log('PASS room tools');
}
async function verifyController(page, song) {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.context().route('**/api/library', async (route) => {
        const response = await route.fetch();
        const data = await response.json();
        data.songs = Array.from({ length: 42 }, (_, i) => ({
            ...song,
            id: 'song' + i,
            artist: '歌手名 ' + i,
            title: '夏の空と海 ' + i + (i % 3 ? '' : ' ずっと遠くまで続いていく夏の夜の思い出'),
            duration: 214,
        }));
        data.users = [
            { id: 'guest', name: 'ゲスト' },
            { id: 'listener', name: 'テストユーザー', favorites: ['song1'] },
        ];
        data.history = data.songs.slice(0, 22).map((s) => ({
            userId: 'listener',
            songId: s.id,
            song: s.title,
            artist: s.artist,
            date: '2026-12-12T09:00:00Z',
        }));
        await route.fulfill({ response, json: data });
    });
    {
        page.on('pageerror', e => console.error(e.message));
        page.on('console', m => { if(m.type()==='error') console.error(m.text()); });
        for (const [width,height,layout] of [[1024,768,'split'],[768,600,'keys'],[375,812,'native'],[320,640,'native']]) {
            await page.setViewportSize({width,height});
            await page.goto(base+'/?touch=1');
            await page.click('#songSearchMode');
            assert.equal(await page.getAttribute('#finder','data-layout'),layout);
            if(process.env.SINGROOM_SCREEN_DIR) await page.screenshot({path:join(process.env.SINGROOM_SCREEN_DIR,'desk'+width+'.png')});
            if(layout!=='native') {
                await page.click('#keys [data-value="か"]');
                await page.click('#keys [data-value="voiced"]');
                assert.equal(await page.inputValue('#search'),'が');
                assert.ok(await page.locator('#keys button').evaluateAll(nodes=>nodes.every(n=>n.offsetWidth>=44&&n.offsetHeight>=44)));
            }
            await page.fill('#search','夏');
            await page.press('#search','Enter');
            await page.click('[data-do=song][data-value="song1"]');
            await page.click('[data-do=reserve][data-value=regular]');
            await page.click('.singers label:has(input[value=listener])');
            assert.ok(await page.isVisible('#reserveFavorite'));
            await page.click('[data-do=cancel]');
            await page.click('#roomBar [data-do=remote]');
            await page.waitForSelector('.mix');
            assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
        }
        await page.setViewportSize({width:1280,height:800});
        await page.goto(base+'/?touch=editor&tool=add');
        await page.waitForSelector('#addDialog[open]');
        const shot = async name=>{
            if(process.env.SINGROOM_SCREEN_DIR) await page.screenshot({path:join(process.env.SINGROOM_SCREEN_DIR,name+'.png')});
        };
        await shot('song311');
        await page.click('.name-lookup button');
        await page.fill('.name-lookup input:visible','歌手名 10');
        await page.selectOption('.name-lookup select:visible',{index:1});
        assert.equal(await page.inputValue('[name=artist]'),'歌手名 10');
        await page.click('.editor-category-nav button:nth-child(5)');
        await page.click('.source-choices:visible [value=file]');
        assert.ok(await page.isVisible('#visualFileLabel'));
        await page.click('.preview-editor-entry');
        await page.waitForSelector('#timelineDialog[open]');
        await shot('editor311');
        assert.deepEqual(errors,[]);
        console.log('Desk + production OK');
    }

    // Both controller sessions must observe the current queue before changing its order.
    await page.context().unroute('**/api/library');
    const stage = await page.context().newPage();
    const other = await page.context().newPage();
    try {
        await stage.goto(base);
        await stage.waitForSelector('#idle');
        await stage.evaluate(async () => {
            const { Player } = await import('/player.js');
            Player.prototype.next = async () => {};
        });
        await page.goto(base + '/?touch=1&view=queue');
        await other.goto(base + '/?touch=1&view=queue');
        await page.goto(base + '/?touch=classic&tool=history');
        assert.equal(new URL(page.url()).searchParams.get('view'), 'history');
        await page.waitForSelector('#page h1');
        assert.equal(await page.locator('#browsePanel').count(), 0);
        await page.click('#roomBar [data-do=queue]');
        for (let i = 0; i < 3; i++) {
            await page.evaluate(async songId => {
                const { channel } = await import('/shared.js');
                await channel.send({ type: 'command', cmd: 'queue', value: { songId } });
            }, song.id);
            await other.locator('.queued').nth(i).waitFor();
        }
        const removes = '[data-do=remove]';
        const third = await other.locator(removes).nth(2).getAttribute('data-value');
        await page.locator('[data-do=down]').first().click();
        await other.locator('[data-do=down]').nth(1).click();
        await other.click('[data-do=apply]');
        await page.waitForFunction(id =>
            document.querySelectorAll('.queued [data-do=remove]')[1]?.dataset.value === id,
        third);
        await page.click('[data-do=apply]');
        await page.waitForFunction(id =>
            document.querySelectorAll('.queued [data-do=remove]')[1]?.dataset.value === id,
        third);
        await other.locator(removes).first().click();
        await other.click('[data-do=apply]');
        await page.waitForFunction(() => document.querySelectorAll('.queued').length === 2);
    } finally {
        await stage.close();
        await other.close();
    }
    assert.deepEqual(errors, []);
    console.log('PASS current controller, legacy redirect and queue conflict protection');
}

async function verifyLongEditor(page, song) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.goto(base + '/?touch=1&view=song&song=' + encodeURIComponent(song.id));
    await page.click('a[href*="touch=editor&tool=edit"]');
    await page.waitForSelector('#addDialog[open]');
    await page.click('.preview-editor-entry');
    await page.waitForSelector('#timelineDialog[open]');
    await page.waitForFunction(() => document.querySelector('#timelineAudio').duration >= 600);
    for (const [width, height] of [
        [960, 540],
        [1280, 720],
    ]) {
        await page.setViewportSize({ width, height });
        const tools = page.locator('.cut-tabs button');
        assert.equal(await tools.count(),6);
        for (const tool of await tools.all()) {
            await tool.click();
            const panel = page.locator('.cut-panel:visible');
            const box = await panel.boundingBox();
            assert.ok(box.x >=0 && box.y>=0 && box.x+box.width<=width &&
                box.y+box.height<=height,JSON.stringify(box));
            assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        }
        assert.ok(
            await page
                .locator('#timelineDialog')
                .evaluate(
                    (d) => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight,
                ),
        );
    }
    await page.fill('.find-line','Line 298');
    await page.click('.line-list button');
    assert.equal(Number(await page.inputValue('#timelineStart')),596);
    await page.click('[data-part-choice="heart"]');
    assert.equal(await page.getAttribute('[data-part-choice="heart"]','aria-pressed'),'true');
    await page.click('#timelineUndo');
    assert.equal(await page.getAttribute('[data-part-choice="heart"]','aria-pressed'),'false');
    await page.locator('#editorSeek').evaluate((el) => {
        el.value = '597.5';
        el.dispatchEvent(new Event('input'));
    });
    await page.click('#jumpNextCue');
    assert.equal(Number(await page.inputValue('#timelineStart')), 598);
    await page.click('#jumpNextNote');
    assert.equal(Number(await page.inputValue('#timelineStart')), 598);
    assert.ok(await page.locator('#timelineViewport').evaluate((e) => e.scrollLeft > 0));
    await page.click('#jumpPrevNote');
    assert.equal(Number(await page.inputValue('#timelineStart')), 597.5);
    const timings = await page.evaluate(() => {
        const values = [];
        for (let i = 0; i < 6; i++) {
            const start = performance.now();
            document.querySelector(i % 2 ? '#jumpPrevNote' : '#jumpNextNote').click();
            values.push(Math.round(performance.now() - start));
        }
        return values;
    });
    console.log('Six note selections (ms)', timings);
    assert.deepEqual(errors, []);
}
async function verifyAlignmentWorkspace(page) {
    let releaseStart;
    let cancelled = false;
    const pendingId = 'fixture-cancel';
    const doneId = 'fixture-done';
    const endpoint = base + '/api/alignment';
    await page.route(endpoint, async route => {
        const data = route.request().postDataJSON();
        if (!releaseStart && !cancelled) {
            await new Promise(resolve => { releaseStart = resolve; });
            await route.fulfill({ json: { id: pendingId } });
            return;
        }
        assert.equal(data.operation, 'align');
        await route.fulfill({ json: { id: doneId } });
    });
    await page.route(endpoint + '/' + pendingId + '/cancel', async route => {
        cancelled = true;
        await route.fulfill({ json: { ok: true } });
    });
    await page.route(endpoint + '/' + doneId, route => route.fulfill({ json: {
        state: 'done', percent: 100,
        result: { metadata: { cache_hit: false }, lines: [
            { text: 'Revised', start: 1.2, end: 2.8, matched: true, confidence: 0.91 },
            { text: 'Second', start: 4, end: 5, matched: false, confidence: 0.2 },
        ] },
    } }));
    const open = async () => {
        await page.locator('.cut-tabs button').nth(1).click();
        await page.click('#timelineSyncOpen');
    };
    await open();
    const viewport = page.viewportSize();
    for (const [width,height] of [[1280,800], [960,540], [375,660]]) {
        await page.setViewportSize({width,height});
        const layout = await page.locator('#timelineSyncDialog').evaluate(dialog => {
            const rect = dialog.getBoundingClientRect();
            const footer = dialog.querySelector('.alignment-footer').getBoundingClientRect();
            return { fits: rect.right <= innerWidth && footer.bottom <= innerHeight,
                overflow: dialog.scrollWidth - dialog.clientWidth };
        });
        assert.ok(layout.fits && layout.overflow <= 2, JSON.stringify({ width, ...layout }));
    }
    if (viewport) await page.setViewportSize(viewport);
    await page.click('#autoAlign');
    await wait(async () => Boolean(releaseStart), 'alignment request pending');
    await page.click('#timelineSyncDialog .menu-back');
    await page.waitForSelector('#timelineSyncDialog', { state: 'hidden' });
    releaseStart();
    await wait(async () => cancelled, 'late job cancellation');
    await open();
    await page.click('#autoAlign');
    await page.waitForFunction(() => document.querySelectorAll('#alignmentReview .confidence-warning').length === 1);
    await page.check('#alignmentOnlyReview');
    assert.equal(await page.locator('#alignmentReview .alignment-review-row').count(), 1);
    assert.match(await page.innerText('#alignmentReviewCount'), /2行中 1行/);
    await page.click('#alignmentReview button');
    assert.equal(Number(await page.inputValue('#timelineStart')), 3);
    await page.click('#timelineUndo');
    await page.click('#timelineRedo');
    console.log('PASS alignment review, delayed cancellation, undo and redo');
}
async function verifyEditor(page, song, replay) {
    page.setDefaultTimeout(10000);
    await page.goto(base + '/?touch=studio');
    await page.waitForSelector('#settingsDialog[open] .settings-topbar');
    assert.ok(
        await page
            .locator('.settings-sidebar')
            .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
    );
    await page.click('#settingsDialog .menu-back');
    await page.goto(base + '/?touch=1&view=song&song=' + encodeURIComponent(song.id));
    await page.click('a[href*="touch=editor&tool=edit"]');
    await page.waitForSelector('#addDialog[open]');
    const title = page.locator('#songForm [name=title]');
    await title.fill('Edited fixture');
    await page.waitForSelector('#addDialog .editor-unsaved:visible');
    const file = page.locator('#scoreFile');
    await file.setInputFiles({
        name: 'test.ust',
        mimeType: 'text/plain',
        buffer: Buffer.from(
            '[#SETTING]\nTempo=120\n[#0000]\nLength=480\nLyric=a\nNoteNum=60\n[#TRACKEND]\n',
        ),
    });
    await page.waitForFunction(() => document.querySelector('#track').options.length > 0);
    await file.setInputFiles({
        name: 'bad.mid',
        mimeType: 'audio/midi',
        buffer: Buffer.from('bad'),
    });
    await page.waitForFunction(
        () => document.querySelector('#scoreFile').files[0]?.name === 'test.ust',
    );
    if (replay) {
        // Two same-name, same-length tracks. Only the second matches 220 Hz after editing.
        const track = (pitch) => [
            77,
            84,
            114,
            107,
            0,
            0,
            0,
            19,
            0,
            255,
            3,
            2,
            65,
            65,
            0,
            144,
            pitch,
            96,
            0xa5,
            0x40,
            128,
            pitch,
            0,
            0,
            255,
            47,
            0,
        ];
        await file.setInputFiles({
            name: 'two.mid',
            mimeType: 'audio/midi',
            buffer: Buffer.from([
                77,
                84,
                104,
                100,
                0,
                0,
                0,
                6,
                0,
                1,
                0,
                2,
                1,
                224,
                ...track(66),
                ...track(56),
            ]),
        });
        await page.waitForFunction(() => document.querySelector('#track').options.length === 2);
        await page.locator('#track').selectOption('1', { force: true });
    }
    const draftTitle = replay ? 'Edited fixture' : '長い曲名の表示確認'.repeat(12);
    await title.fill(draftTitle);
    await page.click('.preview-editor-entry');
    await page.waitForSelector('#timelineDialog[open]');
    assert.equal(await page.innerText('.timeline-draft-title'), draftTitle);
    assert.ok(
        await page.locator('.editor-topbar').evaluate((bar) => {
            const apply = bar.querySelector('#timelineApply').getBoundingClientRect();
            return (
                apply.right <= innerWidth &&
                Math.abs(apply.top - bar.querySelector('.menu-back').getBoundingClientRect().top) <
                    5
            );
        }),
    );
    await page.click('#jumpNextNote');
    assert.ok(await page.isDisabled('#jumpPrevNote'));
    assert.ok(await page.isHidden('#timelineDialog .editor-unsaved'));
    let fixedDrawing;
    for (const mode of ['captions', 'notes', 'balanced']) {
        const choice = page.locator('[data-pane-view="' + mode + '"]');
        await page.locator('.cut-tabs button').nth(2).click();
        await choice.click();
        const [a, b] = await page.evaluate(() =>
            ['timelineViewport', 'timelineNoteViewport'].map(
                (id) => document.getElementById(id).clientHeight,
            ),
        );
        const drawing = await page.evaluate(() =>
            ['timelineSvg', 'timelineNoteSvg'].map(id => document.getElementById(id).getBoundingClientRect().height),
        );
        fixedDrawing ??= drawing;
        assert.deepEqual(drawing, fixedDrawing);
        console.log(mode, a, b);
        assert.ok(mode === 'captions' ? a > b : mode === 'notes' ? a < b : Math.abs(a - b) < 10);
    }
    if (replay) {
        await page.click('#jumpNextCue');
        assert.equal(Number(await page.inputValue('#timelineStart')), 1);
        await page.click('#jumpNextCue');
        assert.equal(Number(await page.inputValue('#timelineStart')), 3);
        assert.ok(await page.isDisabled('#jumpNextCue'));
        await page.click('#jumpPrevCue');
        assert.equal(Number(await page.inputValue('#timelineStart')), 1);
        const field = page.locator('#timelineNoteLyric');
        await field.fill('Revised');
        await field.press('Tab');
        await page.waitForSelector('#timelineDialog .editor-unsaved:visible');
        await page.click('#timelineUndo');
        const firstCue = page.locator('#timelineSvg [data-kind="cue"][data-index="0"]');
        assert.match(await firstCue.textContent(), /First/);
        await page.click('#timelineRedo');
        assert.match(await firstCue.textContent(), /Revised/);
        await page.locator('#timelineNoteSvg [data-kind="note"][data-index="0"]').click();
        await page.keyboard.press('ArrowUp');
    }
    if (process.argv.includes('--alignment-ui')) await verifyAlignmentWorkspace(page);
    await page.click('#timelineApply');
    if (!replay) await title.fill('Edited fixture');
    await page.click('#addDialog button[type=submit]');
    await page.waitForSelector('#addDialog', { state: 'hidden' });
    const library = await (await fetch(base + '/api/library')).json();
    const saved = library.songs.find((s) => s.id === song.id);
    assert.equal(saved.title, 'Edited fixture');
    assert.equal(saved.notes[0].midi, replay ? 57 : 60);
    assert.equal(saved.url, song.url);
    assert.equal(saved.scoreSource.name, replay ? 'two.mid' : 'test.ust');
    if (replay) {
        assert.equal(saved.melodyOriginal[0].midi, 56);
        assert.equal(saved.lyricText, song.lyricText);
        assert.equal(saved.cues[0].text, 'Revised');
        assert.equal(saved.cues[1].part, 'spade');
        assert.equal(saved.cues[1].text, 'Second');
        if (process.argv.includes('--alignment-ui')) {
            assert.equal(saved.cues[0].start, 1.2);
            assert.equal(saved.cues[1].start, 3);
        }
        assert.equal(saved.scoreSource.trackIndex, 1);
    }
    await page.goto(base + '/?touch=1&view=song&song=' + encodeURIComponent(saved.id));
    await page.click('a[href*="touch=editor&tool=edit"]');
    await page.waitForSelector('#addDialog[open]');
    assert.equal(await title.inputValue(), saved.title);
    await title.fill('discard');
    await page.click('#addDialog .menu-back');
    await page.click('#menuConfirmYes');
    assert.equal(
        (await (await fetch(base + '/api/library')).json()).songs.find((s) => s.id === song.id)
            .title,
        'Edited fixture',
    );
    console.log('PASS editor import, failed replacement, save, reload, discard');
}
const longEditor = process.argv.includes('--editor-long');
const stageCheck = process.argv.includes('--stage-ui');
let browser;
stage: try {
    await wait(async () => (await fetch(base + '/api/version').catch(() => null))?.ok, 'server');
    if (migration) migration.ready(await read());
    await post('/api/change', {
        action: 'settings',
        settings: {
            ...(longEditor ? { language: 'en' } : {}),
            firstRunPending: false,
            seenReleaseVersion: (await (await fetch(base + '/api/version')).json()).version,
            scoring: !stageCheck && !migration,
            experimentalCenteredPitch: process.argv.includes('--centered'),
            autoMicLatency: process.argv.includes('--auto-delay'),
            ...(process.argv.includes('--legacy-delay') ? { latency: 100 } : {}),
            aiScoring: process.argv.includes('--ai') || process.argv.includes('--early-ai'),
            resultSeconds: 90,
            mics: Array.from({ length: 4 }, (_, i) =>
                i === 0 || process.argv.includes('--four') ? 'mic' + i : 'off',
            ),
            accompanimentLeakEnabled: false,
        },
    });
    if (process.argv.includes('--ai')) {
        const status = await (await fetch(base + '/api/ai-scoring/status')).json();
        assert.ok(status.ready, 'AI setup incomplete: ' + JSON.stringify(status));
    }
    const corpus = process.env.SINGROOM_BENCH_PJS;
    const earlyAi = process.argv.includes('--early-ai');
    const duration = longEditor ? 600 : corpus ? 16 : earlyAi ? 10 : 6;
    const wave = testWave(duration);
    let song;
    if (migration) {
        song = (await read()).songs.find((s) => s.id === 'check-noise');
    } else {
        const upload = await fetch(base + '/api/upload?name=fixture.wav', {
            method: 'POST',
            headers: { Origin: base },
            body: wave,
        });
        song = {
            id: 'check-noise',
            title: 'Microphone test fixture',
            type: 'file',
            url: (await upload.json()).url,
            duration,
            notes: corpus
                ? JSON.parse(await readFile(join(corpus, 'pjs056-analysis.json'), 'utf8')).notes
                : [{ start: 0, end: 5, midi: 57 }],
        };
        if (longEditor)
            Object.assign(song, {
                title: 'Long session — ' + '夏の夜と冬の空'.repeat(8),
                lyricMode: 'custom',
                cues: Array.from({ length: 300 }, (_, i) => ({
                    start: i * 2,
                    end: i * 2 + 1.8,
                    text: 'Line ' + i,
                })),
                notes: Array.from({ length: 1200 }, (_, i) => ({
                    start: i / 2,
                    end: i / 2 + 0.45,
                    midi: 55 + (i % 12),
                })),
            });
        if (stageCheck)
            Object.assign(song, {
                title: 'Microphone 夜明けの街を抜けて遠くまで続く道を歩いていこう ～ライブバージョン～',
                artist: 'テスト歌手とコーラスグループ',
                composer: '作曲者',
                lyricist: '作詞者',
                year: 2026,
                notes: [],
                lyricMode: 'custom',
                cues: [
                    { start: 0.1, end: 2, text: '字幕テスト' },
                    { start: 2, end: 4.5, kind: 'interlude', text: '間奏' },
                    { start: 4.5, end: 5.95, text: 'ラスト' },
                ],
            });

        if (replay)
            Object.assign(song, {
                lyricMode: 'custom',
                lyricText: '  First  \n\n Second  \n',
                cues: [
                    { start: 1, end: 3, text: 'First', part: 'heart' },
                    { start: 3, end: 5, text: 'Second', part: 'spade' },
                ],
            });
        assert.equal((await post('/api/change', { action: 'song', song })).status, 200);
    }
    browser = await chromium.launch({
        channel: 'msedge',
        headless: true,
        args: lan
            ? ['--no-proxy-server', '--autoplay-policy=document-user-activation-required']
            : process.argv.includes('--standby')
              ? ['--autoplay-policy=no-user-gesture-required']
              : [],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 880 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(e));
    if (process.argv.includes('--standby')) {
        await verifyStandby(page, song);
        break stage;
    }
    if (process.argv.includes('--screens')) {
        await verifyScreens(page,song);
        break stage;
    }
    if (process.argv.includes('--room-tools')) {
        await verifyRoomTools(page,song);
        break stage;
    }
    if (longEditor) {
        await verifyLongEditor(page, song);
        break stage;
    }
    if (process.argv.includes('--controller') || process.argv.includes('--desk')) {
        await verifyController(page, song);
        break stage;
    }
    if (migration) {
        const firstStage = await context.newPage();
        await firstStage.goto(base);
        await firstStage.locator('body').click({ position: { x: 2, y: 2 } });
        await page.goto(base + '/?touch=1');
        await page.click('#songSearchMode');
        await page.fill('#search', 'Microphone');
        await page.press('#search', 'Enter');
        await page.click('[data-do=song][data-value="check-noise"]');
        await page.click('[data-do=reserve][data-value=regular]');
        await page.click('.singers label:has(input[value=singer])');
        await page.click('[data-do=apply]');
        await firstStage.waitForFunction(() =>
            document.querySelector('#rollingLyrics').textContent.includes('First'),
        );
        await firstStage.waitForFunction(
            () =>
                document.querySelector('#media').ended ||
                document.querySelector('#idle').hidden === false,
        );
        await firstStage.waitForSelector('#idle', { state: 'visible' });
        await firstStage.close();
        const beforeEdit = await read();
        assert.equal(beforeEdit.history.length, 2);
        assert.equal(beforeEdit.history[0].userId, 'singer');
        assert.equal(beforeEdit.history[0].song, song.title);
        assert.equal(
            (await post('/api/change', { action: 'settings', settings: { scoring: true } })).status,
            200,
        );
        console.log('PASS original song search, user selection, reservation and natural end');
    }
    if (process.argv.includes('--editor') || replay) {
        await verifyEditor(page, song, replay);
        if (!replay) break stage;
        song.title = 'Edited fixture';
        page.setDefaultTimeout(15000);
    }
    const earlyRequests = [];
    if (earlyAi) {
        await page.route('**/api/ai-scoring/status', route =>
            route.fulfill({ json: { ready: true, installed: true } }));
        await page.route('**/api/ai-scoring/jobs', async route => {
            const request = route.request().postDataJSON();
            const time = await page.locator('#media').evaluate(media => media.currentTime);
            earlyRequests.push({ ...request, time });
            await route.fulfill({ json: { id: 'outro-' + request.mic } });
        });
        await page.route('**/api/ai-scoring/jobs/outro-*', route => route.fulfill({ json: {
            state: 'done', result: { valid: true, score: 88.25, vibratos: [] },
        } }));
        await page.route('**/api/ai-scoring/jobs/outro-*/audio', route =>
            route.fulfill({ json: { ok: true } }));
    }
    if (corpus) {
        await page.route(base + '/bench.wav', (route) =>
            route.fulfill({ path: join(corpus, 'pjs056.wav'), contentType: 'audio/wav' }),
        );
    }
    await page.addInitScript(
        ({ realVoice, microphones, blockAudio }) => {
            window.expectedMics = microphones;
            const Original = window.AudioContext;
            let current;
            window.AudioContext = class extends Original {
                get state() {
                    return blockAudio && !window.audioConfirmed ? 'suspended' : super.state;
                }
                async resume() {
                    if (blockAudio && !window.audioConfirmed)
                        await new Promise((resolve) =>
                            document.addEventListener(
                                'click',
                                () => {
                                    window.audioConfirmed = true;
                                    resolve();
                                },
                                { once: true },
                            ),
                        );
                    return super.resume();
                }
                constructor(options) {
                    super({ ...options, sampleRate: 48000 });
                    current = this;
                }
            };
            Object.defineProperties(navigator.mediaDevices, {
                enumerateDevices: {
                    value: async () => [
                        {
                            kind: 'audiooutput',
                            deviceId: 'default',
                            groupId: 'out',
                            label: 'Test speakers',
                        },
                    ],
                },
                getUserMedia: {
                    value: async (constraints) => {
                        const dest = current.createMediaStreamDestination();
                        const waveform = current.createBuffer(1, 48000 * 2, 48000);
                        const data = waveform.getChannelData(0);
                        for (let i = 0; i < data.length; i++)
                            data[i] = 0.08 * Math.sin((2 * Math.PI * 220 * i) / 48000);
                        const player = current.createBufferSource();
                        player.buffer = realVoice
                            ? await current.decodeAudioData(
                                  await (await fetch('/bench.wav')).arrayBuffer(),
                              )
                            : waveform;
                        player.loop = !realVoice;
                        player.connect(dest);
                        const media = document.getElementById('media');
                        const start = () => player.start(0, media.currentTime);
                        if (realVoice && media.paused)
                            media.addEventListener('playing', start, { once: true });
                        else start();
                        dest.stream.getAudioTracks()[0].getSettings = () => ({
                            deviceId: constraints.audio.deviceId?.exact || 'fake',
                            sampleRate: 48000,
                            noiseSuppression: false,
                        });
                        return dest.stream;
                    },
                },
            });
        },
        {
            realVoice: Boolean(corpus),
            microphones: process.argv.includes('--four') ? 4 : 1,
            blockAudio: process.argv.includes('--block-audio'),
        },
    );
    if (stageCheck) {
        // 曲開始後に古い待機動画の読み込み失敗が届く状況を再現。
        await page.route('**/api/standby-videos', (route) =>
            route.fulfill({ json: [{ url: '/late-video' }] }),
        );
        await page.route('**/late-video', (route) => route.fulfill({ status: 200, body: '' }));
        await page.addInitScript(() => {
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function () {
                if (this.id === 'standbyVideo')
                    return new Promise((_, reject) => {
                        window.rejectStandby = reject;
                    });
                return play.call(this);
            };
        });
    }
    await page.goto(base);
    if (!lan) await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.evaluate(() => {
        const media = document.querySelector('#media');
        window.times = {};
        media.addEventListener('ended', () => (times.end = performance.now()), true);
        const original = window.fetch;
        window.fetch = async (...args) => {
            const result = await original(...args);
            if (
                typeof args[1]?.body === 'string' &&
                args[1].body.includes('"action":"history"') &&
                result.ok
            )
                times.history = performance.now();
            return result;
        };
        function frame() {
            if (document.querySelector('#stageResult:not([hidden]) [data-score]'))
                times.result ??= performance.now();
            if (document.querySelector('.ai-wait')) times.loading ??= performance.now();
            if (
                document.querySelectorAll('#stageResult [data-score]').length ===
                window.expectedMics
            )
                times.allDisplayed ??= performance.now();
            requestAnimationFrame(frame);
        }
        frame();
    });
    const touch = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    touch.setDefaultTimeout(6500);
    if (lan) {
        const { links } = await (await fetch(base + '/api/room')).json();
        const link =
            links.find((x) => !x.global && x.ip.startsWith('192.168.')) ||
            links.find((x) => !x.global);
        assert.ok(link?.qr.startsWith('data:image/png'));
        const library = new URL(link.url).origin + '/api/library';
        assert.equal((await touch.request.get(library)).status(), 401);
        await touch.goto(new URL(link.url).origin + '/?touch=1#pair=invalid');
        await touch.waitForSelector('#pairingError');
        assert.equal(new URL(touch.url()).hash, '');
        assert.equal((await touch.request.get(library)).status(), 401);
        const paired = touch.waitForResponse((r) => r.url().endsWith('/api/pair') && r.ok());
        await touch.goto(link.url);
        await paired;
        await touch.waitForSelector('#songSearchMode');
        assert.ok(!new URL(touch.url()).hash, 'Pairing token should be cleared');
        assert.equal((await touch.request.get(library)).status(), 200);
        const version = await touch.request.get(new URL(link.url).origin + '/api/version');
        assert.ok(version.ok());
        assert.equal((await version.json()).processId, undefined);
        await touch.reload();
    } else await touch.goto(base + '/?touch=1');
    await touch.locator('#songSearchMode').click();
    await touch.locator('#search').fill(replay ? 'Edited fixture' : 'Microphone');
    await touch.locator('#search').press('Enter');
    await touch.locator('#rows').getByText(song.title, { exact: true }).click();
    await touch.locator('[data-do=reserve][data-value=regular]').click();
    await touch.locator('[data-do=apply]').click();
    if (stageCheck) {
        await page.waitForSelector('#lineupCard');
        await page.evaluate(() => window.rejectStandby(new Error('delayed standby error')));
        assert.ok(!(await page.isVisible('#idle')));
        await page.setViewportSize({ width: 1920, height: 1080 });
        for (let n = 1; n <= 5; n++) {
            await touch.evaluate(async (songId) => {
                const { channel } = await import('/shared.js');
                channel.postMessage({ type: 'command', cmd: 'queue', value: { songId } });
            }, song.id);
            await page.waitForFunction(
                (n) => document.querySelectorAll('#lineupList span').length === n,
                n,
            );
        }
        assert.ok(
            await page.evaluate(
                () =>
                    document.querySelector('#lineupList li:last-child').getBoundingClientRect()
                        .bottom <= document.querySelector('#stage').getBoundingClientRect().bottom,
            ),
        );
        await page.waitForSelector('#stageBlackout', { state: 'hidden' });
        assert.ok(
            await page.evaluate(
                () =>
                    document.querySelector('#toast').getBoundingClientRect().bottom <=
                    document.querySelector('#lineupTitle').getBoundingClientRect().top,
            ),
        );
        await page.waitForSelector('#titleCard');
        assert.ok(!(await page.isVisible('#lineupCard')));
        assert.ok(!(await page.isVisible('#rollingLyrics')));
        await page.waitForFunction(() => !document.querySelector('#media').paused);
        await touch.click('#roomBar [data-do=remote]');
        await touch.click('[data-do=command][data-value=pause]');
        await page.waitForSelector('#stageControlNotice.compact-pause', { timeout: 4000 });
        assert.ok(await page.locator('#media').evaluate((el) => el.paused));
        await touch.click('[data-do=command][data-value=pause]');
        await page.waitForFunction(() => !document.querySelector('#media').paused);
        await page.waitForFunction(
            () => {
                const line = document
                    .querySelector('#rollingLyrics .rolling-base')
                    ?.cloneNode(true);
                line?.querySelectorAll('rt').forEach((node) => node.remove());
                return line?.textContent === '字幕テスト';
            },
            null,
            { timeout: 3200 },
        );
        assert.ok(!(await page.isVisible('#lineupCard')));
        await page.waitForSelector('#rollingLyrics .interlude-line', { timeout: 4500 });
        assert.equal(await page.locator('#rollingLyrics .rolling-line').count(), 1);
        await page.waitForFunction(
            () => document.querySelector('#rollingLyrics').textContent.includes('ラスト'),
            null,
            { timeout: 3500 },
        );
        await page.waitForFunction(() => times.end);
        await page.waitForSelector('#lineupCard', { timeout: 12000 });
        assert.equal(await page.locator('#lineupList span').count(), 4);
        console.log('Stage checks passed');
        break stage;
    }

    await page.bringToFront();
    if (process.argv.includes('--block-audio')) {
        await page.waitForSelector('#playbackPermission[open]', { timeout: 10000 });
        await touch.waitForFunction(() =>
            document.querySelector('#toast').textContent.includes('主画面'),
        );
        await page.click('#playbackPermission button');
        await page.waitForSelector('#playbackPermission', { state: 'detached' });
        console.log('PASS LAN pairing, reconnect, and playback permission');
    }
    if (replay) {
        await page.waitForFunction(
            () => document.querySelector('#stage').textContent.includes('Revised'),
            null,
            { timeout: 25000 },
        );
    }
    const skip = process.argv.includes('--skip');
    if (skip) await page.locator('.ai-wait button').click({ timeout: 50000 });
    await page.waitForFunction(() => times.result && times.end, null, { timeout: 50000 });
    if (process.argv.includes('--ai')) {
        const count = process.argv.includes('--four') ? 4 : 1;
        try {
            await page.waitForFunction(
                (total) =>
                    window.times.allDisplayed &&
                    document.querySelectorAll('#stageResult [data-score]').length === total,
                count,
                { timeout: 45000 },
            );
        } catch (error) {
            console.error('AI scores incomplete', await page.locator('#stageResult').innerText());
            throw error;
        }
    }
    const times = await page.evaluate(() => window.times);
    if (process.argv.includes('--ai')) {
        assert.ok(times.loading < times.result);
        assert.match(
            await page.locator('#stageResult').innerText(),
            skip ? /AI結果は履歴|check history/ : /AI採点|AI score/,
        );
    }
    if (earlyAi) {
        assert.equal(earlyRequests.length, 1);
        assert.equal(earlyRequests[0].early, true);
        assert.ok(earlyRequests[0].time >= 5 && earlyRequests[0].time < duration - 1);
        assert.equal(await page.locator('#stageResult [data-score]').first().getAttribute('data-score'), '88.25');
        console.log('PASS AI request during outro and result at song end', earlyRequests[0].time);
    }
    const history = (await read()).history;
    assert.equal(history.length, migration ? 3 : 1);
    assert.equal(history[0].results.length, process.argv.includes('--four') ? 4 : 1);
    if (!migration && !stageCheck) {
        for (const { result } of history[0].results) {
            assert.equal(result.diagnostics.scoreScale, 'soft-low-v1');
            assert.equal(result.scoringPipeline, process.argv.includes('--centered')
                ? 'reference-370-centered-2' : 'reference-370');
        }
    }
    assert.ok(Number.isFinite(times.history));
    const scores = await page
        .locator('#stageResult [data-score]')
        .evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.score)));
    assert.ok(scores.length && scores.every(Number.isFinite));
    if (process.argv.includes('--results-ui')) {
        await touch.click('[data-do=hold]',{timeout:6500});
        await page.waitForFunction(()=>document.querySelector('#resultHoldHint')?.textContent.includes('停止中'));
        await touch.click('[data-do=take]');
        await touch.waitForSelector('#takeBody');
        for (const [i,score] of scores.entries()) {
            await touch.click('[data-do=takeMic][data-value="'+i+'"]');
            assert.ok((await touch.innerText('#takeBody strong')).includes(score.toFixed(2)));
        }
        await page.bringToFront();
        await page.waitForFunction(() => {
            const totals = [...document.querySelectorAll('#stageResult [data-score]')];
            return totals.length && totals.every(el => el.textContent === Number(el.dataset.score).toFixed(2));
        });
        if (process.env.SINGROOM_SCREEN_DIR) {
            await touch.screenshot({path:join(process.env.SINGROOM_SCREEN_DIR,'screen-details.png')});
            await page.locator('#stage').screenshot({path:join(process.env.SINGROOM_SCREEN_DIR,'screen-mics.png')});
        }
        await touch.click('[data-do=cancel]');
        await touch.click('[data-do=hold]');
        await page.waitForFunction(()=>!document.querySelector('#resultHoldHint')?.textContent.includes('停止中'));
        await touch.reload();
        await touch.locator('[data-do=history]').click();
        await touch.locator('#rows').getByText(song.title, { exact: true }).waitFor();
        await touch.click('.history-score');
        await touch.waitForSelector('.history-take');
        await touch.click('#roomBar [data-value=stop]');
        await touch.click('[data-do=apply]');
        await page.waitForSelector('#idle:visible');
        assert.doesNotMatch(await page.locator('#toast').innerText(), /AudioNode|disconnect/i);
        await touch.waitForSelector('#roomBar [data-value=stop]:disabled');
        console.log('PASS result history and stopping after microphone cleanup');
    }
    if (process.argv.includes('--ai') && !skip) {
        const breakdown = await page.locator('#stageResult .ai-breakdown').allTextContents();
        assert.equal(breakdown.length, scores.length);
        for (const item of history[0].aiResults) {
            const { base, applied } = item.result.aiBonus;
            assert.equal(Math.round((base + applied) * 100) / 100, scores[item.mic - 1]);
        }
        console.log(breakdown);
    }
    console.log(
        temp,
        history[0].results.length,
        {
            offsets: history[0].aiResults?.map((item) => item.result.diagnostics.alignmentOffsetMs),
            normal: history[0].results.map((item) => item.result.score),
            pitch: history[0].aiResults?.map((item) => item.result.accuracy),
            coverage: history[0].aiResults?.map((item) => item.result.coverage),
        },
        { scores, spread: Math.max(...scores) - Math.min(...scores) },
        Object.fromEntries(Object.entries(times).map(([k, v]) => [k, Math.round(v - times.end)])),
    );
} finally {
    if (browser) await browser.close();
    node.kill();
    await stopped;
}

if (migration) await migration.verify();
