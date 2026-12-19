import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { standbyFit } from './standby-fit.js';
import { restoreSeparatedVideo } from './editor-media.js';
import { selectOutput, userMessage } from './user-errors.js';
import {
    pitchColor,
    introductionBeforeAudio,
    combineResults,
    bgmTracks,
    shiftScore,
} from './performance-model.js';
import { drawTechnique } from './technique-marks.js';
import { activeMicrophones, recordMicActivity } from './mic-latency-model.js';
import { AutoMicLatency } from './auto-latency.js';
import { mixValue } from './song-info-model.js';
import { recognizedNotes, melodyCenter } from './timeline-model.js';
import { GuideAudio } from './guide-audio.js';
import { guideAvailability, initialMelodyVolume } from './guide-model.js';
import { renderRolling } from './rolling-lyrics.js';
import { openMicrophone, analyzeMicrophone, captureSongTime, noteAt } from './microphone.js';
import { stageResults, stageLoading } from './stage-view.js';
import { animateResults } from './results.js';
import { AiRecording } from './ai-recording.js';
import { scorableReference } from './scoring-policy.js';
import { beginAiAnalysis } from './ai-scoring-ui.js';
export { resultHTML } from './results.js';
import { keyValue, queueEntry, moveReservation, captionFrame } from './room-model.js';
import { progressAt, hasTimes } from './alignment-model.js';
import { $, db, api, change, toast } from './shared.js';
import {
    leakOutputKey,
    leakProfileKey,
    playbackEnvironment,
    validLeakProfile,
} from './accompaniment-leak.js';
import { pitch, evaluate, noteName, scoringPitch } from './engine.js';
import { esc, effectiveCues, captionAt, captionProgress, vocalBounds, rubyHTML } from './model.js';
const colors = ['#ff70aa', '#65c7ff', '#ffe079', '#be95ff'],
    media = $('media'),
    visual = $('visual'),
    bg = $('background');

export class Player {
    constructor(onState) {
        this.onState = onState;
        this.tempo = 1;
        this.mix = {
            tempo: 1,
            audio: db.settings.volume ?? 0.8,
            guide: db.settings.guideVolume ?? 0.18,
            melody: db.settings.melodyVolume ?? 0.18,
            mic: db.settings.micVolume ?? (db.settings.echoEnabled ? 0.18 : 0),
            echo: db.settings.echoEnabled ? (db.settings.echoLevel ?? 0.18) : 0,
        };
        this.guideMedia = new Audio();
        this.guideMedia.onerror = () => {
            if (this.guideEnabled) toast(uiText('player.e3a040335f48'));
        };
        this.bgm = new Audio();
        this.bgm.loop = true;
        this.bgmIndex = 0;
        this.bgm.onended = () => {
            if (this.phase === 'idle' && this.standbySound === 'bgm') {
                this.bgmIndex++;
                this.playBgm('standby');
            }
        };
        this.userId = 'guest';
        this.guideEnabled = false;
        this.centeredPitch = false;
        this.phase = 'idle';
        this.queue = [];
        this.acceptedReservations = new Set();
        this.song = null;
        this.key = 0;
        this.singers = [];
        this.serial = 0;
        this.lastSample = 0;
        this.lastMetric = 0;
        this.lastSync = 0;
        this.lastPublish = 0;
        this.leakRouteRevision = 0;
        this.confirmResolve = null;
        this.frame = 0;
        media.onended = () => {
            if (this.phase === 'playing' && !this.preparingPitch) this.finish(true, true, true);
        };
        media.onerror = () => {
            if (this.phase === 'playing' && !this.preparingPitch)
                this.fail(uiText('player.ad8f7557b8ef'));
        };
        visual.onerror = () => toast(uiText('player.48033c6ec81a'));
        navigator.mediaDevices?.addEventListener('devicechange', () => this.invalidateLeakRoute());
        this.standby();
        requestAnimationFrame((n) => this.tick(n));
    }
    state() {
        return {
            phase: this.phase,
            waitingForAudio: Boolean(this.audioPrompt?.open),
            paused: this.phase === 'playing' && !this.playing(),
            queue: this.queue,
            songId: this.song?.id || null,
            performanceId: this.phase === 'playing' ? this.performanceId : null,
            title: this.song?.title || '',
            time: this.time(),
            duration: this.duration(),
            key: this.key,
            scoring: db.settings.scoring !== false,
            userId: this.userId,
            resultPaused: Boolean(this.resultPaused),
            resultHistoryId: this.phase === 'results' ? this.resultHistoryId : null,
            resultSource: this.phase === 'results' ? this.resultSource : null,
            offsets: {
                lyric: this.song?.lyricOffset || 0,
                video: this.song?.visual?.offset || 0,
                score: this.song?.scoreOffset || 0,
            },
            mix: { ...this.mix, tempo: this.tempo },
            guideEnabled: this.guideEnabled,
            guideAvailability: guideAvailability(this.song, this.phase),
            playbackEnvironment: playbackEnvironment(db.settings.playbackEnvironment),
            accompanimentLeakActive:
                this.phase === 'playing' && this.singers.some((m) => m.leakProfile),
        };
    }
    lineup() {
        const visible =
            this.lineupVisible !== false &&
            ['preparing', 'intro'].includes(this.phase) &&
            this.song;
        $('lineupCard').hidden = !visible;
        if (!visible) return;
        $('idle').hidden = true;
        $('lineupTitle').textContent = this.song.title;
        $('lineupArtist').textContent = this.song.artist || uiText('player.fa3d7f5db4de');
        const rows =
            this.queue
                .slice(0, 5)
                .map(
                    (e) =>
                        '<li><span>' +
                        esc(
                            db.songs.find((s) => s.id === e.songId)?.title ||
                                uiText('player.d758cf179dd6'),
                        ) +
                        '</span><small>' +
                        esc(
                            db.songs.find((s) => s.id === e.songId)?.artist ||
                                uiText('player.fa3d7f5db4de'),
                        ) +
                        '</small></li>',
                )
                .join('') || uiText('player.2417b89df01c');
        if (this.lineupRows !== rows) {
            $('lineupList').innerHTML = rows;
            this.lineupRows = rows;
        }
    }
    publish() {
        this.lineup();
        this.onState(this.state());
    }
    async darken(token) {
        const overlay = $('stageBlackout');
        this.blackoutToken = token;
        overlay.hidden = false;
        const current = await this.transition(1, token);
        if (this.blackoutToken === token) overlay.hidden = true;
        return current;
    }
    async transition(seconds, token) {
        await new Promise((resolve) => {
            this.introResolve = resolve;
            this.timer = setTimeout(resolve, seconds * 1000);
        });
        this.introResolve = null;
        return token === this.serial;
    }
    usesYoutubeClock() {
        return false;
    }
    time() {
        if (!this.song) return 0;
        return this.usesYoutubeClock() ? this.yt?.getCurrentTime?.() || 0 : media.currentTime || 0;
    }
    duration() {
        if (!this.song) return 0;
        return this.usesYoutubeClock()
            ? this.yt?.getDuration?.() || 0
            : Number.isFinite(media.duration)
              ? media.duration
              : 0;
    }
    playing() {
        return (
            this.phase === 'playing' &&
            (this.usesYoutubeClock() ? this.yt?.getPlayerState?.() === 1 : !media.paused)
        );
    }
    async audio() {
        if (!this.ctx) {
            this.ctx = new AudioContext();
            await this.ctx.audioWorklet.addModule('pitch-worklet.js');
            this.shift = new AudioWorkletNode(this.ctx, 'key-shift', { outputChannelCount: [2] });
            this.playbackBus = this.ctx.createGain();
            this.playbackBus.connect(this.ctx.destination);
            this.ctx.addEventListener('sinkchange', () => this.invalidateLeakRoute());
            this.guideAudio = new GuideAudio(this.ctx, this.playbackBus);
            this.guideShift = new AudioWorkletNode(this.ctx, 'key-shift', {
                outputChannelCount: [2],
            });
            this.ctx
                .createMediaElementSource(this.guideMedia)
                .connect(this.guideShift)
                .connect(this.playbackBus);
            this.ctx.createMediaElementSource(media).connect(this.shift).connect(this.playbackBus);
        }
        if (this.phase === 'preparing' && this.ctx.state === 'suspended')
            await this.resumeForPlayback();
        else await this.ctx.resume();
        this.leakOutputSelected =
            (await selectOutput(this.ctx, db.settings.output || '', toast)) || !db.settings.output;
    }
    resumeForPlayback() {
        if (this.resumePending) return this.resumePending;
        const token = this.serial;
        const ctx = this.ctx;
        const stopped = new Promise((_, reject) => {
            this.cancelResume = () => reject(new DOMException('Playback stopped', 'AbortError'));
        });
        const timer = setTimeout(() => {
            if (token !== this.serial || ctx.state !== 'suspended') return;
            const dialog = document.createElement('dialog');
            this.audioPrompt = dialog;
            dialog.id = 'playbackPermission';
            const message = document.createElement('p');
            message.id = 'playbackPermissionText';
            dialog.setAttribute('aria-labelledby', message.id);
            message.textContent = uiText('playback.permission');
            const play = document.createElement('button');
            play.type = 'button';
            play.className = 'primary';
            play.textContent = uiText('playback.continue');
            play.onclick = () =>
                ctx.resume().catch(() => {
                    message.textContent = uiText('playback.retry');
                });
            dialog.addEventListener('cancel', (event) => event.preventDefault());
            dialog.append(message, play);
            document.body.append(dialog);
            dialog.showModal();
            this.publish();
        }, 900);
        this.resumePending = Promise.race([ctx.resume(), stopped]).finally(() => {
            clearTimeout(timer);
            this.audioPrompt?.close();
            this.audioPrompt?.remove();
            this.audioPrompt = this.cancelResume = this.resumePending = null;
            if (token === this.serial) this.publish();
        });
        return this.resumePending;
    }
    invalidateLeakRoute() {
        this.leakRouteRevision++;
        this.leakOutput = null;
        this.cancelLeakCalibration?.();
        this.syncLeakProfiles();
    }
    syncLeakProfiles() {
        const output =
            this.scoring &&
            db.settings.accompanimentLeakEnabled === true &&
            playbackEnvironment(db.settings.playbackEnvironment) === 'speakers' &&
            !this.usesYoutubeClock() &&
            (this.ctx?.sinkId || '') === (db.settings.output || '')
                ? this.leakOutput
                : null;
        const profiles = Array.isArray(db.settings.accompanimentLeakProfiles)
            ? db.settings.accompanimentLeakProfiles
            : [];
        for (const mic of this.singers) {
            const key = output && leakProfileKey(output, mic, this.ctx.sampleRate);
            const match = key ? profiles.find((p) => p?.key === key && validLeakProfile(p)) : null;
            if (
                match?.key === mic.leakProfile?.key &&
                match?.measuredAt === mic.leakProfile?.measuredAt
            )
                continue;
            mic.leakProfile = match ?? null;
            mic.capture.port.postMessage(mic.leakProfile);
        }
    }
    async microphones(token) {
        this.singers = [];
        await this.audio();
        this.aiClock = {};
        this.aiEnabled = false;
        if (this.scoring && db.settings.aiScoring === true) {
            try {
                const status = await api('/api/ai-scoring/status');
                if (token !== this.serial) return;
                this.aiEnabled = status.ready;
                if (!status.ready) toast(uiText('ai.notReady'));
            } catch {
                toast(uiText('ai.notReady'));
            }
        }
        if (token !== this.serial) return;
        const used = new Set();
        for (const [index, id] of (
            db.settings.mics || [db.settings.mic || '', 'off', 'off', 'off']
        ).entries()) {
            if (index > 3 || id === 'off') continue;
            try {
                let mic;
                mic = await openMicrophone(
                    this.ctx,
                    id,
                    db.settings,
                    index,
                    (data) => {
                        if (mic && token === this.serial) this.capture(mic, data);
                    },
                    { reference: this.playbackBus },
                );
                const actual = mic.settings.deviceId || id;
                if (token !== this.serial || used.has(actual)) {
                    mic.stop();
                    if (token !== this.serial) return;
                    toast(uiText('player.18708ecfdebf'));
                    continue;
                }
                used.add(actual);
                mic.autoLatency = new AutoMicLatency(mic.latency);
                mic.lastSound = -Infinity;
                mic.hadSound = false;
                if (this.aiEnabled) mic.aiRecording = new AiRecording();
                this.singers.push(mic);
            } catch (e) {
                toast(uiText('player.82db38e24ffc') + (index + 1) + '：' + e.message);
            }
        }
        if (!this.singers.length) {
            this.scoring = false;
            toast(uiText('player.142f24f555d3'));
        }
        const revision = this.leakRouteRevision;
        const output =
            this.scoring && this.singers.length && this.leakOutputSelected
                ? await leakOutputKey(this.ctx).catch(() => null)
                : null;
        if (token !== this.serial) return;
        this.leakOutput = revision === this.leakRouteRevision ? output : null;
        this.syncLeakProfiles();
        this.updateMicLegend();
    }
    capture(m, { samples, echoReference, audioTime, leakCorrected }) {
        if (!this.scoring || !this.playing()) return;
        if (leakCorrected) m.leakWindows = (m.leakWindows || 0) + 1;
        const outputDelay = this.usesYoutubeClock()
                ? 0
                : (this.ctx.outputLatency || 0) +
                  (this.ctx.baseLatency || 0) +
                  (this.key ? 0.035 : 0),
            at = captureSongTime(
                this.time(),
                this.ctx.currentTime,
                audioTime,
                samples.length,
                this.ctx.sampleRate,
                m.latency,
                outputDelay,
                this.tempo,
            );
        if (at < 0 || (m.frames.length && at <= m.frames.at(-1).t)) return;
        if (!this.earlyAnalysis) m.aiRecording?.add(
            samples,
            this.ctx.sampleRate,
            at,
            this.tempo,
            this.key,
            audioTime,
            this.aiClock,
            m.latency || 0,
        );
        const i = noteAt(
                this.song.notes,
                at,
                db.settings.scoringPolicy?.referenceConfidence ?? 0.5,
            ),
            target = i < 0 ? null : this.song.notes[i].midi + this.key,
            alignedEcho = m.leakProfile ? echoReference : null,
            p =
                i < 0
                    ? {
                          midi: null,
                          rms: Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length),
                          confidence: 0,
                      }
                    : analyzeMicrophone(
                          m,
                          samples,
                          this.ctx.sampleRate,
                          db.settings,
                          target,
                          this.centeredPitch,
                          alignedEcho,
                      );
        if (i >= 0 && alignedEcho) m.leakPitchGuard = true;
        if (p.echoRejected) m.leakPitchRejects = (m.leakPitchRejects || 0) + 1;
        if (p.noisePitchScreened) {
            m.noisePitchScreen ??= { version: 1, rejected: 0, recovered: 0 };
            if (p.noiseRejected) m.noisePitchScreen.rejected++;
            if (p.noiseRecovered && p.midi !== null) m.noisePitchScreen.recovered++;
        }
        if (db.settings.autoMicLatency === true && i >= 0) {
            const baseTime = captureSongTime(
                this.time(),
                this.ctx.currentTime,
                audioTime,
                samples.length,
                this.ctx.sampleRate,
                0,
                outputDelay,
                this.tempo,
            );
            m.latency = m.autoLatency.update(
                baseTime,
                p,
                this.song.notes,
                this.key,
                this.tempo,
                db.settings.octaveScoring !== false,
            );
        }
        const gate = Number(db.settings.gate) || 0.015;
        recordMicActivity(m, p.rms, this.time(), p.quietRetry && p.midi !== null ? p.rms : gate);
        m.activity?.observe(at, p.rms, Number(db.settings.gate) || 0.015);
        this.updateMicLegend();
        if (i < 0) {
            m.last = null;
            m.display.reset();
            m.tracker.reset();
            return;
        }
        const displayMidi = m.display.update(
            scoringPitch(p.displayMidi ?? p.midi, target, db.settings.octaveScoring !== false),
        );
        m.last =
            p.midi === null
                ? null
                : p.midi +
                  displayMidi -
                  scoringPitch(p.midi, target, db.settings.octaveScoring !== false);
        m.frames.push({
            displayMidi,
            t: at,
            midi: p.midi,
            rawMidi: p.rawMidi,
            uncertain: p.uncertain,
            rms: p.rms,
            confidence: p.confidence,
            target,
            noteIndex: i,
        });
    }
    updateMicLegend() {
        const active = activeMicrophones(this.singers, this.time());
        const html = this.singers
            .map((m) => {
                const on = active.includes(m),
                    delta = Math.round(m.latency - m.autoLatency.initial);
                return (
                    '<span style="color:' +
                    colors[m.index] +
                    ';opacity:' +
                    (on ? 1 : 0.4) +
                    '">● MIC ' +
                    (m.index + 1) +
                    ' · ' +
                    (on
                        ? uiText('player.02610634f3de') + (delta > 0 ? '+' : '') + delta + 'ms'
                        : uiText('player.7fe19804676e')) +
                    '</span>'
                );
            })
            .join('　');
        if ($('micLegend').innerHTML !== html) $('micLegend').innerHTML = html;
    }
    stopMic() {
        for (const mic of this.singers) {
            try {
                mic.stop();
            } catch (error) {
                console.warn('Microphone cleanup failed', error);
            }
        }
    }
    stopMedia() {
        this.bgmTicket = (this.bgmTicket || 0) + 1;
        this.guideAudio?.stop();
        this.guideMedia?.pause();
        this.bgm?.pause();
        $('standbyVideo').pause();
        media.pause();
        visual.pause();
        bg.pause();
        this.yt?.pauseVideo?.();
        this.ytVisual?.pauseVideo?.();
    }
    hideMedia() {
        for (const id of [
            'media',
            'visual',
            'background',
            'ytAudioWrap',
            'ytVisualWrap',
            'standbyVideo',
        ])
            $(id).hidden = true;
    }
    standby() {
        $('stageBlackout').hidden = true;
        $('rollingLyrics').innerHTML = '';
        this.phase = 'idle';
        this.controlNotice('');
        this.resultPaused = false;
        this.song = null;
        this.hideMedia();
        $('titleCard').hidden = true;
        $('pitchArea').hidden = true;
        $('stageResult').hidden = true;
        $('lyricBase').textContent = '';
        $('lyricSung').textContent = '';
        $('wordLyrics').textContent = '';
        $('nextLyric').textContent = '';
        $('idle').hidden = false;
        $('stage').classList.remove('performing');
        this.publish();
        this.startStandbyVideo().catch((e) => toast(e.message));
    }
    async startStandbyVideo() {
        const request = (this.standbyRequest = Symbol());
        const token = this.serial;
        const active = () =>
            this.phase === 'idle' && token === this.serial && request === this.standbyRequest;
        this.standbyClipUrl = null;
        this.standbySound = 'pending';
        let clips;
        try {
            clips = (await api('/api/standby-videos')).filter(
                (c) => db.settings.standbyVideos?.[c.url]?.enabled !== false,
            );
        } catch (error) {
            if (!active()) return;
            toast(error.message);
            clips = [];
        }
        if (!active()) return;
        if (!clips.length) {
            this.standbySound = 'bgm';
            return this.playBgm('standby');
        }
        let attempt = 0,
            index = 0,
            failures = 0;
        const video = $('standbyVideo');
        const fallback = () => {
            ++attempt;
            video.pause();
            video.hidden = true;
            this.standbyClipUrl = null;
            this.standbySound = 'bgm';
            $('idle').hidden = false;
            this.playBgm('standby');
        };
        const next = () => {
            if (!active()) return;
            const clip = ++attempt;
            const current = () => active() && clip === attempt;
            const failed = () => {
                if (!current()) return;
                if (++failures >= clips.length) {
                    fallback();
                    toast(uiText('player.5af6272d1e02'));
                } else {
                    index = (index + 1) % clips.length;
                    next();
                }
            };
            this.standbySound = 'pending';
            this.standbyClipUrl = clips[index].url;
            this.bgmTicket = (this.bgmTicket || 0) + 1;
            this.bgm.pause();
            video.src = this.standbyClipUrl;
            video.dataset.fit = standbyFit(db.settings.standbyVideos?.[this.standbyClipUrl]?.fit);
            video.muted = false;
            video.volume = Math.max(
                0,
                Math.min(
                    1,
                    (db.settings.volume ?? 0.8) *
                        (db.settings.standbyVideos?.[this.standbyClipUrl]?.volume ?? 1),
                ),
            );
            video.hidden = false;
            $('idle').hidden = true;
            // 遅れて音声トラックが判明した場合も動画を優先する。
            const updateAudio = () => {
                if (!current() || video.paused || video.readyState < 2) return;
                if (
                    video.mozHasAudio ||
                    video.webkitAudioDecodedByteCount ||
                    video.audioTracks?.length
                ) {
                    if (this.standbySound !== 'video') {
                        this.standbySound = 'video';
                        ++this.bgmTicket;
                        this.bgm.pause();
                    }
                } else if (this.standbySound === 'pending') {
                    this.standbySound = 'bgm';
                    this.playBgm('standby');
                }
            };
            video.ontimeupdate = updateAudio;
            video.onplaying = updateAudio;
            video.onerror = failed;
            video.onended = () => {
                if (!current()) return;
                failures = 0;
                index = (index + 1) % clips.length;
                next();
            };
            video
                .play()
                .then(updateAudio)
                .catch((error) => {
                    if (!current()) return;
                    if (error.name === 'NotAllowedError') fallback();
                    else failed();
                });
        };
        await selectOutput(video, db.settings.output || '', toast).catch((e) => toast(e.message));
        next();
    }
    async verify(source) {
        if (source.type !== 'file' || !/^\/(media|backgrounds)\//.test(source.url || ''))
            throw Error(uiText('player.4d6d75034f73'));
        return source;
    }
    async start(input, options = {}) {
        if (!input) return;
        this.cancelLeakCalibration?.();
        clearTimeout(this.timer);
        if (this.phase !== 'idle') await this.finish(false, false);
        const token = ++this.serial;
        this.performanceId = crypto.randomUUID();
        this.earlyAnalysis = null;
        this.aiProgress = null;
        this.tempo = 1;
        this.mix.tempo = 1;
        this.guideCenter = undefined;
        this.guideDrawTime = undefined;
        this.durationSaved = false;
        this.youtubeLocalAudio = false;
        this.preparingPitch = false;
        this.lineupVisible = true;
        this.phase = 'preparing';
        this.controlNotice('');
        this.song = restoreSeparatedVideo(input);
        this.userId = options.userId || 'guest';
        this.guideEnabled = options.guide !== false;
        this.mix.guide =
            this.guideEnabled && Number.isFinite(options.guideLevel)
                ? mixValue('guide', options.guideLevel)
                : (db.settings.guideVolume ?? 0.18);
        this.lastGuideSetting = db.settings.guideVolume;
        const prefersMelody = db.users?.find(user => user.id === this.userId)?.settings?.guide;
        this.mix.melody = initialMelodyVolume(this.song, options, db.settings, prefersMelody);
        this.lastMelodySetting = db.settings.melodyVolume;
        this.bgm.pause();
        $('standbyVideo').pause();
        $('rollingLyrics').innerHTML = '';
        this.key = keyValue(options.key ?? input.defaultKey);
        this.publish();
        try {
            if (!(await this.darken(token))) return;
            let s = this.song;
            const source = await this.verify(s, uiText('player.a2902b1e557c'), s);
            if (token !== this.serial) return;
            if (!source) {
                this.standby();
                await this.next();
                return;
            }
            Object.assign(s, { type: source.type, url: source.url, videoId: source.videoId });
            if (s.url !== input.url || s.visual?.url !== input.visual?.url)
                await change('song', { song: s });
            this.cues = s.lyricMode === 'off' || s.lyricMode === 'native' ? [] : effectiveCues(s);
            this.bounds = vocalBounds({
                ...s,
                ...(s.lyricMode === 'off' ? { cues: [], lyricText: '' } : {}),
            });
            $('rollingLyrics').style.left = (s.subtitleLayout?.x ?? 50) + '%';
            $('rollingLyrics').style.right = 'auto';
            $('rollingLyrics').style.bottom = (s.subtitleLayout?.bottom ?? 3) + '%';
            this.captionKey = null;
            this.scoring = db.settings.scoring !== false && Boolean(s.notes?.length);
            this.centeredPitch = db.settings.experimentalCenteredPitch === true;
            this.singers = [];
            this.stopMedia();
            this.hideMedia();
            $('idle').hidden = true;
            $('stageResult').hidden = true;
            $('pitchArea').hidden = true;
            $('lyricBase').textContent = '';
            $('lyricSung').textContent = '';
            $('wordLyrics').textContent = '';
            $('nextLyric').textContent = '';
            $('stage').classList.add('performing');
            $('range').textContent = '—';
            for (const id of ['scoop', 'turn', 'vibrato', 'fall']) $(id).textContent = '0';
            this.card();
            $('titleCard').hidden = true;
            await this.audio();
            if (token !== this.serial) return;
            this.shift.parameters.get('semitones').value = this.key;
            media.src = s.url;
            media.volume = db.settings.volume ?? 0.8;
            media.load();
            if (token !== this.serial) return;
            const separate = s.visual && s.visual.type !== 'same';
            $('ytAudioWrap').classList.toggle('accompaniment-small', Boolean(separate));
            if (s.visual?.type === 'file') {
                await this.verify(s.visual);
                visual.src = s.visual.url;
                visual.load();
            } else if (
                s.visual?.type === 'background' ||
                (s.type === 'file' && /\.(mp3|wav|ogg|m4a)$/i.test(s.url))
            ) {
                const choices = await api('/api/backgrounds'),
                    b = choices.find((b) => b.category === s.category);
                if (b) {
                    bg.src = b.url;
                    bg.load();
                } else bg.removeAttribute('src');
            }
            if (token !== this.serial) return;
            if (s.guideVocal?.url) {
                await this.audio();
                this.guideMedia.src = s.guideVocal.url;
                this.guideMedia.load();
            } else this.guideMedia.removeAttribute('src');
            if (this.guideEnabled) await this.audio();
            this.applyMix();
            if (this.scoring || this.mix.echo > 0 || this.mix.mic > 0)
                await this.microphones(token);
            this.applyMix();
            if (token !== this.serial) return;
            this.phase = 'intro';
            this.publish();
            if (!(await this.transition(3, token))) return;
            if (!(await this.darken(token))) return;
            this.lineupVisible = false;
            $('lineupCard').hidden = true;
            this.card();
            const preRoll = introductionBeforeAudio(this.cues, s.lyricMode === 'native');
            $('rollingLyrics').hidden = true;
            if (preRoll) {
                this.publish();
                if (!(await this.transition(4, token))) return;
                $('titleCard').hidden = true;
            }
            this.showOpening = !preRoll;
            this.lastScorableEnd = (this.song.notes || []).reduce((end, note) =>
                scorableReference(note, db.settings.scoringPolicy?.referenceConfidence)
                    ? Math.max(end, note.end) : end, -Infinity);
            this.phase = 'playing';
            $('lineupCard').hidden = true;
            media.hidden = Boolean(separate);
            await media.play();
            if (s.visual?.type === 'file') {
                visual.hidden = false;
                visual.currentTime = Math.max(0, s.visual.offset || 0);
                await visual.play().catch(() => toast(uiText('player.3b7df2e944f8')));
            } else if (
                bg.getAttribute('src') &&
                (s.visual?.type === 'background' || /\.(mp3|wav|ogg|m4a)$/i.test(s.url))
            ) {
                bg.hidden = false;
                bg.play().catch(() => {});
            }
            if (token !== this.serial) return;
            this.applyMix();
            this.syncGuide(true);
            $('pitchArea').hidden = !this.scoring;
            this.publish();
        } catch (e) {
            if (token === this.serial) this.fail(e.message);
        }
    }
    card() {
        $('cardTitle').textContent = this.song.title;
        $('cardArtist').textContent = this.song.artist || '';
        $('cardMeta').textContent = this.song.year
            ? this.song.year + uiText('player.62ef900a8f5d')
            : '';
        $('cardAuthors').textContent = [
            this.song.lyricist ? uiText('player.bdb5f6945802') + this.song.lyricist : '',
            this.song.composer ? uiText('player.54ab28c731fb') + this.song.composer : '',
        ]
            .filter(Boolean)
            .join('\n');
        $('titleCard').hidden = false;
    }
    fail(message) {
        toast(message);
        clearTimeout(this.timer);
        this.introResolve?.();
        this.introResolve = null;
        this.serial++;
        this.earlyAnalysis?.cancel();
        this.earlyAnalysis = null;
        this.stopMedia();
        this.stopMic();
        this.standby();
    }
    startAiAnalysis(historyId, singers, early = false) {
        return beginAiAnalysis({
            historyId,
            singers,
            notes: this.song.notes.map(note => ({ ...note })),
            device: db.settings.aiScoringDevice || 'cpu',
            octaves: db.settings.octaveScoring !== false,
            gate: Number(db.settings.gate) || 0.015,
            policy: db.settings.scoringPolicy,
            autoMicLatency: db.settings.autoMicLatency === true,
            early,
            onUpdate: items => {
                if (historyId === this.performanceId) this.aiProgress?.(items);
            },
        });
    }
    analyzeDuringOutro(time) {
        if (!this.aiEnabled || !this.scoring || this.earlyAnalysis || !this.playing()) return;
        const end = this.lastScorableEnd;
        // Leave the final microphone windows intact, including positive manual/device delay.
        const delay = Math.max(0, ...this.singers.map(mic => mic.latency || 0)) / 1000 +
            (this.ctx?.outputLatency || 0) + (this.ctx?.baseLatency || 0) + 0.24;
        if (!Number.isFinite(end) || time < end + delay * this.tempo || this.duration() <= time) return;
        const singers = activeMicrophones(this.singers, 0, true).filter(mic => mic.aiRecording?.length);
        if (!singers.length) return;
        this.earlyAnalysis = this.startAiAnalysis(this.performanceId, singers, true);
    }
    async finish(show = true, advance = true, natural = false) {
        if (this.phase === 'idle') return;
        if (show && ['ending', 'results'].includes(this.phase)) return;
        clearTimeout(this.timer);
        const finishToken = ++this.serial;
        this.cancelResume?.();
        this.introResolve?.();
        this.introResolve = null;
        this.confirmResolve?.();
        this.stopMedia();
        this.hideMedia();
        this.controlNotice('');
        this.stopMic();
        const s = this.song,
            phase = this.phase;
        this.phase = 'ending';
        const results =
            this.scoring && phase === 'playing'
                ? activeMicrophones(this.singers, 0, true).map((m) => ({
                      mic: m.index + 1,
                      result: evaluate(
                          m.frames,
                          s.notes,
                          this.key,
                          db.settings.octaveScoring !== false,
                          {
                              policy: db.settings.scoringPolicy,
                              centeredPitch: this.centeredPitch,
                              leakWindows: m.leakWindows,
                              leakPitchRejects: m.leakPitchRejects,
                              leakPitchGuard: m.leakPitchGuard,
                              noisePitchScreen: m.noisePitchScreen,
                              onsets: m.activity?.times,
                              processing: m.processing?.count
                                  ? {
                                        meanMs: m.processing.totalMs / m.processing.count,
                                        maxMs: m.processing.maxMs,
                                        windowMs: (4096 / this.ctx.sampleRate) * 1000,
                                        hopMs: 40,
                                    }
                                  : null,
                          },
                      ),
                  }))
                : [];
        const precomputed = natural && show ? this.earlyAnalysis : null;
        const historyId = this.earlyAnalysis && !precomputed
            ? crypto.randomUUID() : this.performanceId || crypto.randomUUID();
        if (!precomputed && phase === 'playing') this.earlyAnalysis?.cancel();
        this.earlyAnalysis = null;
        if (s && phase === 'playing')
            await change('history', {
                entry: {
                    id: historyId,
                    songId: s.id,
                    userId: this.userId,
                    song: s.title,
                    artist: s.artist || '',
                    date: new Date().toISOString(),
                    results,
                },
            });
        if (!natural || !show || !results.length) {
            for (const m of this.singers) delete m.aiRecording;
        }
        if (finishToken !== this.serial) return;
        // The result heading already identifies the song. Keep the closing card
        // and its transitions only for performances without a score screen.
        const showResults = show && results.length > 0;
        if (!showResults && !(await this.darken(finishToken))) return;
        $('rollingLyrics').innerHTML = '';
        this.hideMedia();
        $('titleCard').hidden = true;
        $('lineupCard').hidden = true;
        $('pitchArea').hidden = true;
        $('lyricBase').textContent = '';
        $('lyricSung').textContent = '';
        $('wordLyrics').textContent = '';
        $('nextLyric').textContent = '';
        if (show && natural && !showResults) {
            this.card();
            this.publish();
            if (!(await this.transition(4, finishToken))) return;
            $('titleCard').hidden = true;
        }
        if (showResults) {
            let displayed = results;
            this.resultSource = 'normal';
            this.resultHistoryId = historyId;
            let mode = '';
            if (this.aiEnabled && natural) {
                const active = new Set(results.map((r) => r.mic));
                const stage = $('stageResult');
                stage.hidden = false;
                stage.innerHTML = stageLoading(s,active.size);
                this.publish();
                const skip = new Promise((resolve) => {
                    stage.querySelector('button').onclick = () => resolve(false);
                });
                this.aiProgress = items => {
                    if (this.serial !== finishToken || this.phase !== 'ending') return;
                    const completed = items.filter(item =>
                        ['done', 'error', 'cancelled'].includes(item.state)).length;
                    const current = items.find(item => item.state === 'running');
                    const progress = stage.querySelector('.ai-wait progress');
                    if (!progress) return;
                    if (completed || current?.progress)
                        progress.value = completed + (current?.progress || 0);
                    stage.querySelector('.ai-count').textContent = uiText('ai.completed', {
                        0: completed, 1: items.length,
                    });
                };
                const analysis = precomputed || this.startAiAnalysis(historyId,
                    this.singers.filter(mic => active.has(mic.index + 1)));
                this.aiProgress(analysis.items);
                const finished = await Promise.race([analysis.done.then(() => true), skip]);
                if (this.serial !== finishToken) return;
                const available = new Map(
                    analysis.items
                        .filter(
                            (i) =>
                                i.state === 'done' &&
                                i.result?.valid &&
                                Number.isFinite(i.result.score),
                        )
                        .map((i) => [i.mic, i.result]),
                );
                if (finished && available.size === results.length) {
                    displayed = results.map(({ mic }) => ({ mic, result: available.get(mic) }));
                    this.resultSource = 'ai';
                    mode = uiText('ai.final');
                } else {
                    mode = uiText(finished ? 'ai.fallback' : 'ai.deferred');
                }
            }
            this.phase = 'results';
            $('stageResult').hidden = false;
            const entries = db.settings.resultGrouping === 'combined'
                ? [{mic:0,result:combineResults(displayed)}] : displayed;
            $('stageResult').innerHTML = stageResults(s,mode,entries,this.key);
            animateResults($('stageResult'));
            this.playBgm('result');
            this.publish();

            if (
                !(await this.resultWait(
                    Math.max(1, Number(db.settings.resultSeconds) || 30),
                    finishToken,
                ))
            )
                return;
        }
        if (!(await this.darken(finishToken))) return;
        this.standby();
        if (advance) await this.next();
    }
    async playBgm(kind) {
        const ticket = (this.bgmTicket = (this.bgmTicket || 0) + 1);
        if (
            (kind === 'standby' && this.phase !== 'idle') ||
            (kind === 'result' && this.phase !== 'results')
        )
            return;
        const phase = this.phase;
        const tracks = bgmTracks(db.settings, kind),
            track = tracks[(this.bgmIndex || 0) % Math.max(1, tracks.length)],
            url = track?.url;
        this.bgmTrackVolume = track?.volume ?? 1;
        this.bgm.loop = kind === 'result' || tracks.length < 2;
        if (!url) {
            this.bgm.pause();
            this.bgm.removeAttribute('src');
            this.bgm.load?.();
            return;
        }
        if (this.bgm.getAttribute('src') !== url) this.bgm.src = url;
        this.bgm.volume = Math.max(
            0,
            Math.min(1, Number(db.settings.bgmVolume ?? 0.25) * (this.bgmTrackVolume ?? 1)),
        );
        await selectOutput(this.bgm, db.settings.output || '', toast);
        if (this.phase === phase && ticket === this.bgmTicket) {
            if (kind === 'result') this.bgm.currentTime = 0;
            this.bgm.play().catch((error) => {
                if (
                    ticket !== this.bgmTicket ||
                    this.phase !== phase ||
                    error.name === 'AbortError'
                )
                    return;
                this.bgmGesture = true;
                toast(uiText('player.59ba45991f84'));
            });
        }
    }
    async resultWait(seconds, token) {
        this.resultRemaining = seconds * 1000;
        this.resultPaused = false;
        await new Promise((resolve) => {
            this.introResolve = resolve;
            this.resultStarted = performance.now();
            this.timer = setTimeout(resolve, this.resultRemaining);
        });
        this.introResolve = null;
        return token === this.serial;
    }
    toggleResultHold() {
        if (this.resultPaused) {
            this.resultStarted = performance.now();
            this.timer = setTimeout(() => this.introResolve?.(), this.resultRemaining);
        } else {
            clearTimeout(this.timer);
            this.resultRemaining = Math.max(
                0,
                this.resultRemaining - (performance.now() - this.resultStarted),
            );
        }
        this.resultPaused = !this.resultPaused;
        if ($('resultHoldHint'))
            $('resultHoldHint').textContent = this.resultPaused
                ? uiText('player.2a14f6990839')
                : uiText('player.1485b1f21634');
        this.publish();
    }
    enqueue(value, requestId) {
        if (requestId && this.acceptedReservations.has(requestId)) return true;
        const entry = queueEntry(value);
        const song = db.songs.find(item => item.id === entry.songId);
        if (!song) return false;
        if (value?.priority) this.queue.unshift(entry);
        else this.queue.push(entry);
        if (requestId) {
            this.acceptedReservations.add(requestId);
            if (this.acceptedReservations.size > 512)
                this.acceptedReservations.delete(this.acceptedReservations.values().next().value);
        }
        this.publish();
        toast(
            (value?.priority
                ? uiText('player.8141acf50cb1')
                : uiText('player.c9fb44b895c6')) +
                song.title + ' / ' + (song.artist || uiText('player.fa3d7f5db4de')),
            false,
            'reservation',
        );
        return true;
    }
    async next() {
        if (this.phase !== 'idle') return;
        while (this.queue.length) {
            const entry = this.queue.shift(),
                s = db.songs.find((s) => s.id === entry.songId);
            this.publish();
            if (s) {
                await this.start(s, {
                    key: entry.key,
                    userId: entry.userId,
                    guide: entry.guide,
                    guideLevel: entry.guideLevel,
                });
                break;
            }
        }
    }
    seek(t) {
        if (this.earlyAnalysis) {
            this.earlyAnalysis.cancel();
            this.earlyAnalysis = null;
            this.performanceId = crypto.randomUUID();
            this.publish();
        }
        this.aiClock = {};
        if (this.phase !== 'playing') return;
        t = Math.max(0, Math.min(this.duration() || Infinity, t));
        for (const m of this.singers) {
            m.aiRecording?.truncate(t);
            m.activity?.truncate(t);
            m.frames = m.frames.filter((f) => f.t < t);
            m.lastSound = -Infinity;
            m.tracker.reset();
            m.display.reset();
        }
        this.usesYoutubeClock() ? this.yt.seekTo(t, true) : (media.currentTime = t);
        this.syncVisual(true);
        this.syncGuide(true);
    }
    syncVisual(force = false) {
        if (!this.song) return;
        const target = Math.max(0, this.time() + (this.song.visual?.offset || 0));
        if (this.song.visual?.type === 'file') {
            if (visual.readyState && (force || Math.abs(visual.currentTime - target) > 0.3))
                visual.currentTime = target;
            if (this.playing() && visual.paused) visual.play().catch(() => {});
            if (!this.playing()) visual.pause();
        }
    }
    async command(cmd, value) {
        if (this.preparingPitch && ['pause', 'rewind', 'forward', 'restart', 'seek'].includes(cmd))
            return toast(uiText('player.e31d31a0d814'));
        switch (cmd) {
            case 'playbackEnvironment':
                if (!['speakers', 'headphones'].includes(value)) return;
                await change('settings', { settings: { playbackEnvironment: value } });
                this.syncLeakProfiles();
                this.publish();
                break;
            case 'mix': {
                const kind = value?.kind;
                if (!['tempo', 'guide', 'melody', 'mic', 'audio', 'echo'].includes(kind)) return;
                if (
                    (kind === 'melody' && !guideAvailability(this.song, this.phase).melody) ||
                    (kind === 'guide' && !guideAvailability(this.song, this.phase).vocal)
                )
                    return;
                const level = mixValue(kind, value.value);
                if (level === null) return;
                if (kind === 'tempo') {
                    this.setTempo(level);
                    this.controlNotice(
                        uiText('player.2cd43dacc6ea') + Math.round(this.tempo * 100) + '%',
                    );
                } else {
                    this.mix[kind] = level;
                    if (kind === 'guide') this.guideEnabled = level > 0;
                    this.controlNotice(
                        {
                            audio: uiText('player.d02817fda640'),
                            guide: uiText('player.89ca509da65f'),
                            melody: uiText('player.51d8965cd7aa'),
                            mic: uiText('player.1530b574fcfc'),
                            echo: uiText('player.cf37446f5e6c'),
                        }[kind] +
                            ' ' +
                            Math.round(level * 100),
                    );
                    this.publish();
                    await change('settings', {
                        settings: {
                            volume: this.mix.audio,
                            guideVolume: this.mix.guide,
                            ...(kind === 'melody' ? { melodyVolume: this.mix.melody } : {}),
                            micVolume: this.mix.mic,
                            echoLevel: this.mix.echo,
                            echoEnabled: this.mix.echo > 0,
                        },
                    });
                    this.applyMix();
                    this.syncGuide(true);
                    if (
                        (this.mix.mic > 0 || this.mix.echo > 0) &&
                        this.phase === 'playing' &&
                        !this.singers.length
                    )
                        await this.microphones(this.serial);
                }
                break;
            }
            case 'guideLevel': {
                if (!guideAvailability(this.song, this.phase).vocal) return;
                const level = Number(value);
                if (![0, 0.18, 0.5].includes(level)) return;
                this.mix.guide = level;
                this.guideEnabled = level > 0;
                if (this.guideEnabled) await this.audio();
                this.applyMix();
                this.syncGuide(true);
                this.controlNotice(
                    uiText('player.2e2be51fe7ab') +
                        (level === 0
                            ? uiText('player.01c2df03fd3f')
                            : level === 0.18
                              ? uiText('player.6a7339bb7597')
                              : uiText('player.7d4ca7f48eff')),
                );
                break;
            }
            case 'guide':
                if (!guideAvailability(this.song, this.phase).vocal) return;
                this.guideEnabled = Boolean(value);
                if (this.guideEnabled) await this.audio();
                this.syncGuide(true);
                break;
            case 'play':
                await this.start(
                    db.songs.find(
                        (s) => s.id === (typeof value === 'string' ? value : value.songId),
                    ),
                    { key: value?.key },
                );
                break;
            case 'queue':
                if (this.enqueue(value)) await this.next();
                break;
            case 'remove': {
                const at = this.queue.findIndex((e) => e.id === value);
                if (at >= 0) {
                    this.queue.splice(at, 1);
                    toast(uiText('player.c3c5ce07982c'));
                }
                this.publish();
                break;
            }
            case 'moveQueue':
                if (moveReservation(this.queue, value.id, value.delta, value.neighborId))
                    toast(uiText('player.5021b3ce786b'));
                else toast(uiText('touch.queueChanged'));
                this.publish();
                break;
            case 'next':
                this.controlNotice(uiText('player.46730361c0d6'));
                if (this.phase !== 'idle') await this.finish(false, false);
                await this.next();
                break;
            case 'stop':
                this.controlNotice(uiText('player.bd885900da0b'));
                await this.finish(false, true);
                break;
            case 'pause':
                if (this.phase === 'results') {
                    this.toggleResultHold();
                    break;
                }
                if (this.phase === 'idle') {
                    await this.audio();
                    await this.startStandbyVideo();
                    break;
                }
                if (this.phase !== 'playing') return;
                if (this.playing()) {
                    this.stopMedia();
                } else {
                    this.usesYoutubeClock() ? this.yt.playVideo() : await media.play();
                    if (!bg.hidden) bg.play().catch(() => {});
                }
                this.syncVisual(true);
                this.syncGuide(true);
                this.controlNotice(
                    this.playing() ? uiText('player.d25e1490afd4') : uiText('player.b8aaf2c6e030'),
                    !this.playing(),
                );
                break;
            case 'rewind':
                this.seek(this.time() - 10);
                this.controlNotice(uiText('player.6512d1d08b0d'));
                break;
            case 'forward':
                this.seek(this.time() + 10);
                this.controlNotice(uiText('player.950f29eb3191'));
                break;
            case 'seek':
                this.seek(value);
                this.controlNotice(uiText('player.87fa60405cc0'));
                break;
            case 'restart':
                if (!this.song) return;
                this.controlNotice(uiText('player.a85184b75c14'));
                for (const m of this.singers) {
                    m.frames = [];
                    m.hadSound = false;
                    m.lastSound = -Infinity;
                    m.tracker.reset();
                    m.display.reset();
                }
                this.seek(0);
                if (!this.playing()) await this.command('pause');
                break;
            case 'keyDown':
            case 'keyUp':
                if (this.phase !== 'playing') return;
                if (this.preparingPitch) return;
                this.key = Math.max(-6, Math.min(6, this.key + (cmd === 'keyUp' ? 1 : -1)));
                this.shift.parameters.get('semitones').value = this.key;
                this.controlNotice(
                    uiText('player.02d7a82ef045') + (this.key > 0 ? '+' : '') + this.key,
                );
                if (this.guideShift) this.guideShift.parameters.get('semitones').value = this.key;
                for (const m of this.singers) {
                    m.frames = [];
                    m.lastSound = -Infinity;
                    m.tracker.reset();
                    m.display.reset();
                }
                break;
            case 'videoEarlier':
            case 'videoLater': {
                if (!this.song || this.phase !== 'playing') return;
                await this.adjustVideo(cmd === 'videoLater' ? 0.1 : -0.1);
                break;
            }
            case 'scoreEarlier':
            case 'scoreLater': {
                if (!this.song || this.phase !== 'playing') return;
                const delta = cmd === 'scoreLater' ? 0.1 : -0.1;
                if (this.earlyAnalysis) {
                    this.earlyAnalysis.cancel();
                    this.earlyAnalysis = null;
                    this.performanceId = crypto.randomUUID();
                }
                this.song = shiftScore(this.song, delta);
                this.lastScorableEnd = (this.song.notes || []).reduce((end, note) =>
                    scorableReference(note, db.settings.scoringPolicy?.referenceConfidence)
                        ? Math.max(end, note.end) : end, -Infinity);
                for (const m of this.singers)
                    for (const f of m.frames) {
                        const i = noteAt(
                            this.song.notes,
                            f.t,
                            db.settings.scoringPolicy?.referenceConfidence ?? 0.5,
                        );
                        f.noteIndex = i;
                        f.target = i < 0 ? null : this.song.notes[i].midi + this.key;
                    }
                const saved = db.songs.find((s) => s.id === this.song.id);
                if (saved) await change('song', { song: shiftScore(saved, delta) });
                this.controlNotice(
                    uiText('player.b9511c8de938') +
                        this.song.scoreOffset.toFixed(1) +
                        uiText('player.9dcdc2b289b9'),
                );
                break;
            }
            case 'lyricEarlier':
            case 'lyricLater':
                if (!this.song) return;
                this.song.lyricOffset =
                    (this.song.lyricOffset || 0) + (cmd === 'lyricLater' ? 0.1 : -0.1);
                this.cues = effectiveCues(this.song);
                this.bounds = vocalBounds(this.song);
                const saved = db.songs.find((s) => s.id === this.song.id);
                if (saved)
                    await change('song', {
                        song: { ...saved, lyricOffset: this.song.lyricOffset },
                    });
                this.controlNotice(
                    uiText('player.857817b3adec') +
                        this.song.lyricOffset.toFixed(1) +
                        uiText('player.9dcdc2b289b9'),
                );
                break;
        }
        this.publish();
    }
    controlNotice(text, hold = false) {
        const root = $('stageControlNotice');
        if (!root) return;
        clearTimeout(this.controlNoticeTimer);
        root.textContent = text;
        root.hidden = !text;
        root.classList.remove('compact-pause');
        if (!text) return;
        this.controlNoticeTimer = setTimeout(() => {
            if (this.phase === 'playing' && !this.playing() && (hold || media.paused)) {
                root.textContent = uiText('player.b8aaf2c6e030');
                root.classList.add('compact-pause');
            } else root.hidden = true;
        }, 1800);
    }
    async adjustVideo(delta) {
        const token = this.serial,
            s = this.song;
        let v = s.visual;
        if (!v || v.type === 'same') {
            v = { type: s.type, url: s.url, videoId: s.videoId, offset: 0 };
            visual.src = media.src;
            visual.load();
            visual.hidden = false;
            media.hidden = true;
            s.visual = v;
        }
        if (v.type === 'background') return toast(uiText('player.f7e15b15a2a9'));
        v.offset = Math.round(((v.offset || 0) + delta) * 1000) / 1000;
        this.syncVisual(true);
        const saved = db.songs.find((x) => x.id === s.id);
        if (saved) await change('song', { song: { ...saved, visual: { ...v } } });
        this.controlNotice(
            uiText('player.090f555b4dde') + v.offset.toFixed(1) + uiText('player.9dcdc2b289b9'),
        );
    }
    async refreshSettings() {
        this.syncLeakProfiles();
        if (this.phase === 'idle' && this.standbyClipUrl) {
            const v = $('standbyVideo'),
                setting = db.settings.standbyVideos?.[this.standbyClipUrl];
            v.dataset.fit = standbyFit(setting?.fit);
            v.volume = Math.max(
                0,
                Math.min(1, (db.settings.volume ?? 0.8) * (setting?.volume ?? 1)),
            );
            if (setting?.enabled === false) {
                v.pause();
                v.hidden = true;
                $('idle').hidden = false;
                this.startStandbyVideo().catch((e) => toast(e.message));
            }
        }
        this.bgm.volume = Math.max(
            0,
            Math.min(1, Number(db.settings.bgmVolume ?? 0.25) * (this.bgmTrackVolume ?? 1)),
        );
        const signature = JSON.stringify([
            bgmTracks(db.settings, 'standby'),
            bgmTracks(db.settings, 'result'),
            db.settings.output,
        ]);
        if (this.bgmSignature !== signature) {
            this.bgmSignature = signature;
            if (this.phase === 'results') this.playBgm('result');
            else if (this.phase === 'idle') {
                if (this.standbySound === 'bgm') this.playBgm('standby');
                if (this.standbyClipUrl)
                    selectOutput($('standbyVideo'), db.settings.output || '', toast).catch((e) =>
                        toast(e.message),
                    );
            }
        }
        const prior = this.mix.mic + this.mix.echo;
        Object.assign(this.mix, {
            audio: mixValue('audio', db.settings.volume ?? 0.8),
            guide:
                this.lastGuideSetting !== db.settings.guideVolume
                    ? mixValue('guide', db.settings.guideVolume ?? 0.18)
                    : this.mix.guide,
            melody:
                this.lastMelodySetting !== db.settings.melodyVolume
                    ? mixValue('melody', db.settings.melodyVolume ?? 0.18)
                    : this.mix.melody,
            mic: mixValue('mic', db.settings.micVolume ?? (db.settings.echoEnabled ? 0.18 : 0)),
            echo: mixValue('echo', db.settings.echoEnabled ? (db.settings.echoLevel ?? 0.18) : 0),
        });
        this.lastGuideSetting = db.settings.guideVolume;
        this.lastMelodySetting = db.settings.melodyVolume;
        this.applyMix();
        if (
            prior === 0 &&
            this.mix.mic + this.mix.echo > 0 &&
            this.phase === 'playing' &&
            !this.singers.length
        ) {
            await this.microphones(this.serial);
            this.applyMix();
        }
    }
    applyMix() {
        media.preservesPitch = true;
        this.guideMedia.preservesPitch = true;
        media.volume = this.mix.audio;
        this.yt?.setVolume?.(this.mix.audio * 100);
        this.guideMedia.volume = this.mix.guide;
        for (const mic of this.singers) mic.echo?.setLevels(this.mix.mic, this.mix.echo);
        media.playbackRate = this.tempo;
        visual.playbackRate = this.tempo;
        this.guideMedia.playbackRate = this.tempo;
        if (this.guideShift) this.guideShift.parameters.get('semitones').value = this.key;
    }
    setTempo(value) {
        this.tempo = value;
        this.mix.tempo = value;
        this.applyMix();
        this.syncVisual(true);
    }
    syncGuide(force = false) {
        if (!this.guideMedia) return;
        if (!this.song?.guideVocal?.url || !this.guideEnabled || !this.playing()) {
            this.guideMedia.pause();
            return;
        }
        const t = this.time();
        if (
            this.guideMedia.readyState &&
            (force || Math.abs(this.guideMedia.currentTime - t) > 0.25)
        )
            this.guideMedia.currentTime = Math.max(0, t);
        if (this.guideMedia.ended && t < this.guideMedia.duration - 0.1)
            this.guideMedia.currentTime = t;
        if (this.guideMedia.paused && !this.guideMedia.ended && !this.guideStarting) {
            this.guideStarting = true;
            this.guideMedia
                .play()
                .catch(() => {})
                .finally(() => {
                    this.guideStarting = false;
                });
        }
    }
    draw(t) {
        const active = activeMicrophones(this.singers, t);
        const canvas = $('pitchCanvas'),
            w = Math.floor(canvas.clientWidth * devicePixelRatio),
            h = Math.floor(canvas.clientHeight * devicePixelRatio);
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const c = canvas.getContext('2d'),
            notes = this.song.notes || [],
            reliable = notes.filter((n) =>
                scorableReference(n, db.settings.scoringPolicy?.referenceConfidence ?? 0.5),
            ),
            near = reliable.filter(
                (n) =>
                    scorableReference(n, db.settings.scoringPolicy?.referenceConfidence ?? 0.5) &&
                    n.end > t - 2 &&
                    n.start < t + 7,
            ),
            stamp = performance.now(),
            elapsed = stamp - (this.guideDrawTime ?? stamp - 16);
        this.guideDrawTime = stamp;
        this.guideCenter = melodyCenter(reliable, t, this.key, this.guideCenter, elapsed);
        const center = this.guideCenter,
            y = (n) => h / 2 - ((n - center) * h) / 22,
            x = (s) => ((s - t + 2) / 9) * w,
            lane = Math.max(3, 5 * devicePixelRatio),
            barH = Math.max(10 * devicePixelRatio, lane * active.length);
        c.clearRect(0, 0, w, h);
        c.lineWidth = 1;
        for (let n = -12; n <= 12; n++) {
            c.strokeStyle = '#ffffff13';
            c.beginPath();
            c.moveTo(0, y(Math.round(center) + n));
            c.lineTo(w, y(Math.round(center) + n));
            c.stroke();
        }
        for (const n of near) {
            c.fillStyle = '#84878d';
            c.fillRect(
                x(n.start),
                y(n.midi + this.key) - barH / 2,
                Math.max(2, ((n.end - n.start) / 9) * w),
                barH,
            );
        }
        for (const [laneIndex, m] of active.entries()) {
            for (const segment of recognizedNotes(m.frames, t - 2)) {
                const n = notes[segment.noteIndex];
                if (!n) continue;
                segment.start = Math.max(n.start, segment.start);
                segment.end = Math.min(n.end, segment.end);
                if (segment.end <= segment.start) continue;
                c.fillStyle = pitchColor(m.index, segment.error ?? (segment.matched ? 0 : 2));
                c.fillRect(
                    x(segment.start),
                    y(segment.midi) - barH / 2 + (barH / Math.max(1, active.length)) * laneIndex,
                    Math.max(2, x(segment.end) - x(segment.start)),
                    barH / Math.max(1, active.length),
                );
            }
        }
        for (const m of active) {
            for (const event of m.analysis?.events || []) {
                if (event.time >= t - 2 && event.time < t + 7)
                    drawTechnique(
                        c,
                        event.type,
                        x(event.time),
                        Math.max(
                            46 * devicePixelRatio,
                            y(event.midi) - barH / 2 - 26 * devicePixelRatio,
                        ),
                        colors[m.index],
                        38 * devicePixelRatio,
                    );
            }
        }
        c.strokeStyle = '#ffffffaa';
        c.beginPath();
        c.moveTo(x(t), 0);
        c.lineTo(x(t), h);
        c.stroke();
        $('liveNote').textContent = active
            .map((m) => 'M' + (m.index + 1) + ' ' + noteName(m.last))
            .join(' / ');
    }
    tick(now) {
        requestAnimationFrame((n) => this.tick(n));
        if (now - this.lastPublish > 500) {
            this.lastPublish = now;
            this.publish();
        }
        if (this.phase !== 'playing') return;
        const t = this.time();
        this.analyzeDuringOutro(t);
        if (t >= 4) this.showOpening = false;
        $('titleCard').hidden = !this.showOpening;
        $('rollingLyrics').hidden = this.showOpening;
        if (!this.showOpening && (!this.lastLyricRender || now - this.lastLyricRender > 40)) {
            renderRolling($('rollingLyrics'), this.cues, t, this.song.furigana !== false);
            this.lastLyricRender = now;
        }
        this.guideAudio?.update(
            this.song.notes || [],
            t,
            this.key,
            this.mix.melody > 0 && this.playing(),
            this.mix.melody * 0.3,
        );
        this.syncGuide();
        if (!this.durationSaved && this.duration() > 0) {
            this.durationSaved = true;
            change('duration', {
                id: this.song.id,
                url: this.song.url,
                duration: this.duration(),
            }).catch((e) => toast(uiText('player.a7d374f1d46e') + e.message));
        }
        if (now - this.lastSync > 500) {
            this.lastSync = now;
            this.syncVisual();
        }
        if (this.scoring && this.playing() && now - this.lastMetric > 500) {
            this.lastMetric = now;
            const active = activeMicrophones(this.singers, t);
            for (const m of active)
                m.analysis = evaluate(
                    m.frames,
                    this.song.notes,
                    this.key,
                    db.settings.octaveScoring !== false,
                    { policy: db.settings.scoringPolicy, onsets: m.activity?.times },
                );
            const valid = active.map((m) => m.analysis).filter((r) => r.valid);
            $('scoop').textContent = valid.reduce((n, r) => n + r.scoops, 0);
            $('turn').textContent = valid.reduce((n, r) => n + r.turns, 0);
            $('vibrato').textContent = valid.reduce((n, r) => n + r.vibratos.length, 0);
            $('fall').textContent = valid.reduce((n, r) => n + (r.falls || 0), 0);
        }
        if (this.scoring) this.draw(t);
    }
}
