// SPDX-License-Identifier: GPL-3.0-only
import { t } from './i18n.js';
import { controlIcon } from './control-icons.js';

let current = null;
const clock = seconds => Math.floor(seconds / 60) + ':' +
    String(Math.floor(seconds % 60)).padStart(2, '0');

export function mountMediaControls(media, { start = 0, length = Infinity } = {}) {
    media.controls = false;
    if (media.tagName === 'AUDIO') media.classList.add('custom-media-source');
    const panel = document.createElement('div');
    panel.className = 'media-controls';
    panel.dataset.transient = '';
    const play = document.createElement('button');
    const position = document.createElement('input');
    const time = document.createElement('output');
    const mute = document.createElement('button');
    play.type = mute.type = 'button';
    position.type = 'range';
    position.min = 0;
    position.step = '.05';
    position.setAttribute('aria-label', t('room.seek'));
    panel.append(play, position, time, mute);
    media.after(panel);

    function bounds() {
        const duration = Number.isFinite(media.duration) ? media.duration : 0;
        const from = Math.min(start, duration);
        return [from, Math.min(duration, from + length)];
    }
    function display() {
        const [from, to] = bounds();
        const value = Math.max(0, Math.min(to - from, media.currentTime - from));
        position.max = Math.max(0, to - from);
        position.disabled = to <= from;
        position.value = value;
        time.textContent = clock(value) + ' / ' + clock(to - from);
        position.setAttribute('aria-valuetext', time.textContent);
        play.setAttribute('aria-label', t(media.paused ? 'media.play' : 'media.pause'));
        play.innerHTML = controlIcon(media.paused ? 'play' : 'pause');
        mute.textContent = t(media.muted ? 'media.unmute' : 'media.mute');
        mute.setAttribute('aria-pressed', String(media.muted));
    }
    for (const event of ['durationchange','loadedmetadata','timeupdate','play','pause','ended','volumechange','emptied']) {
        media.addEventListener(event, display);
    }
    media.addEventListener('loadedmetadata', () => {
        if (start) media.currentTime = bounds()[0];
    });
    media.addEventListener('play', () => {
        if (current && current !== media) current.pause();
        current = media;
    });
    media.addEventListener('timeupdate', () => {
        if (Number.isFinite(length) && media.currentTime >= bounds()[1]) media.pause();
    });
    play.onclick = () => {
        if (!media.paused) return media.pause();
        const [from, to] = bounds();
        if (media.ended || media.currentTime < from || (to > from && media.currentTime >= to - .05))
            media.currentTime = from;
        media.play().catch(() => { time.textContent = t('media.failed'); });
    };
    position.oninput = () => { media.currentTime = bounds()[0] + Number(position.value); };
    mute.onclick = () => { media.muted = !media.muted; };
    media.addEventListener('error', () => { time.textContent = t('media.failed'); });
    const syncVisibility = () => { panel.hidden = media.hidden; };
    new MutationObserver(syncVisibility).observe(media, { attributes: true, attributeFilter: ['hidden'] });
    syncVisibility();
    display();
    return panel;
}

