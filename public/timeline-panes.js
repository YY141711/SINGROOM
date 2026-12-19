import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
// Both views render the same edit model. The second SVG is a view, never a second draft.
export function setupTimelinePanes({ svg, viewport, zoom, unified, onPreference }) {
    const parent = viewport.parentElement,
        stack = document.createElement('div');
    stack.className = 'timeline-pane-stack';
    parent.insertBefore(stack, viewport);
    stack.append(viewport);
    const ruler = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ruler.classList.add('timeline-fixed-ruler');
    ruler.setAttribute('height', '24');
    stack.prepend(ruler);
    const noteViewport = document.createElement('div');
    noteViewport.className = 'timeline-note-viewport';
    noteViewport.id = 'timelineNoteViewport';
    const noteSvg = document.createElementNS(svg.namespaceURI, 'svg');
    noteSvg.id = 'timelineNoteSvg';
    noteSvg.setAttribute('tabindex', '0');
    noteSvg.setAttribute('aria-label', uiText('timeline-panes.71fd467b2662'));
    noteViewport.append(noteSvg);
    stack.append(noteViewport);
    const divider = document.createElement('div');
    divider.className = 'timeline-pane-divider';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-orientation', 'horizontal');
    divider.setAttribute('aria-label', uiText('timeline.pane.resize'));
    stack.insertBefore(divider, noteViewport);
    const defaultRatio = 0.42;
    let paneRatio = null;
    let shownRatio = defaultRatio;
    const sizePanes = () => {
        const available = Math.max(0, stack.clientHeight - 32);
        const minimum = Math.min(60, available / 2);
        const captionHeight = available * (paneRatio ?? defaultRatio);
        // The first caption starts below the waveform. Keep it visible in the initial split.
        const preferred = paneRatio === null
            ? Math.max(captionHeight, Math.min(146, available - 96))
            : captionHeight;
        const applied = Math.max(minimum, Math.min(available - minimum, preferred));
        stack.style.setProperty('--cue-pane-height', `${applied}px`);
        shownRatio = available > 0 ? applied / available : defaultRatio;
        divider.hidden = unified.checked;
        divider.setAttribute('aria-valuemin', '15');
        divider.setAttribute('aria-valuemax', '85');
        divider.setAttribute('aria-valuenow', String(Math.round(shownRatio * 100)));
        // Divider changes viewport height. The drawing keeps one pixel per SVG unit.
        svg.style.height = `${unified.checked ? total : base}px`;
        noteSvg.style.height = `${total - base}px`;
    };
    divider.onpointerdown = (event) => {
        event.preventDefault();
        divider.setPointerCapture(event.pointerId);
    };
    divider.onpointermove = (event) => {
        if (!divider.hasPointerCapture(event.pointerId)) return;
        paneRatio = Math.max(
            0.15,
            Math.min(
                0.85,
                (event.clientY - stack.getBoundingClientRect().top - 24) /
                    Math.max(1, stack.clientHeight - 32),
            ),
        );
        sizePanes();
    };
    divider.onkeydown = (event) => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        paneRatio = Math.max(
            0.15,
            Math.min(0.85, shownRatio + (event.key === 'ArrowUp' ? -0.05 : 0.05)),
        );
        sizePanes();
    };
    let base = 170,
        total = 420,
        width = 700,
        origin = null,
        updating = false;
    const handlers = {};
    for (const name of [
        'pointerdown',
        'pointermove',
        'pointerup',
        'pointercancel',
        'lostpointercapture',
        'contextmenu',
        'dblclick',
    ])
        handlers[name] = svg['on' + name];
    function mapped(event, pane) {
        const rect = (pane === noteViewport ? noteSvg : svg).getBoundingClientRect();
        const coordinate =
            pane === noteViewport
                ? base + ((event.clientY - rect.top) * (total - base)) / Math.max(1, rect.height)
                : ((event.clientY - rect.top) * (unified.checked ? total : base)) /
                  Math.max(1, rect.height);
        return new Proxy(event, {
            get(target, key) {
                if (key === 'clientY') return svg.getBoundingClientRect().top + coordinate;
                if (key === 'screenClientY') return target.clientY;
                const value = Reflect.get(target, key, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    }
    for (const name of Object.keys(handlers)) {
        function handle(e, pane) {
            if (name === 'pointerdown') origin = pane;
            const used = origin || pane;
            handlers[name]?.(mapped(e, used));
            if (['pointerup', 'pointercancel', 'lostpointercapture'].includes(name)) origin = null;
        }
        svg['on' + name] = (e) => handle(e, viewport);
        noteSvg['on' + name] = (e) => handle(e, noteViewport);
        viewport.addEventListener(name, (event) => {
            if (event.target !== viewport) return;
            const adjusted = new Proxy(event, {
                get(target, key) {
                    if (key === 'clientY')
                        return Math.min(target.clientY, svg.getBoundingClientRect().top + base - 1);
                    const value = Reflect.get(target, key, target);
                    return typeof value === 'function' ? value.bind(target) : value;
                },
            });
            handle(adjusted, viewport);
        });
    }
    function timeRuler() {
        const px = Number(zoom.value),
            tick = px >= 160 ? 0.5 : px >= 60 ? 1 : 5,
            left = viewport.scrollLeft,
            view = viewport.clientWidth;
        ruler.setAttribute('width', view);
        let html = '';
        for (let t = Math.floor(left / px / tick) * tick; t < (left + view) / px; t += tick) {
            const x = t * px - left;
            html += `<text x="${x + 3}" y="14">${t}s</text><path d="M${x} 18v6" stroke="#9399ab"/>`;
        }
        ruler.innerHTML = html;
    }
    function redraw() {
        if (updating) return;
        updating = true;
        total = Number(svg.dataset.fullHeight || svg.getAttribute('height'));
        base = Number(svg.dataset.noteStart || 170);
        width = Number(svg.getAttribute('width'));
        noteViewport.hidden = unified.checked;
        stack.classList.toggle('unified', unified.checked);
        svg.setAttribute('height', unified.checked ? total : base);
        svg.setAttribute('viewBox', `0 0 ${width} ${unified.checked ? total : base}`);
        noteSvg.setAttribute('width', width);
        noteSvg.setAttribute('height', total - base);
        noteSvg.setAttribute('viewBox', `0 ${base} ${width} ${total - base}`);
        noteSvg.innerHTML = svg.innerHTML;
        for (const node of noteSvg.querySelectorAll('[id]')) {
            if (node.id === 'timelineCursor') node.id = 'timelineNoteCursor';
            else node.removeAttribute('id');
        }
        timeRuler();
        sizePanes();
        updating = false;
    }
    new MutationObserver((records) => {
        if (records.some((r) => r.type === 'childList' && r.target === svg)) {
            redraw();
            return;
        }
        for (const record of records) {
            const target = record.target;
            if (target.id === 'timelineCursor') {
                const cursor = noteSvg.querySelector('#timelineNoteCursor');
                cursor?.setAttribute(
                    record.attributeName,
                    target.getAttribute(record.attributeName),
                );
            } else if (target.id === 'timelineImportGhost') {
                const ghost = noteSvg.querySelector('.timeline-import-ghost');
                ghost?.setAttribute('transform', target.getAttribute('transform'));
            } else if (
                target.dataset?.kind &&
                ['stroke', 'stroke-width'].includes(record.attributeName)
            ) {
                const mirror = noteSvg.querySelector(
                    `[data-kind="${target.dataset.kind}"][data-index="${target.dataset.index}"]`,
                );
                mirror?.setAttribute(
                    record.attributeName,
                    target.getAttribute(record.attributeName),
                );
            }
        }
    }).observe(svg, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['x1', 'x2', 'transform', 'stroke', 'stroke-width'],
    });
    let syncing = false;
    for (const pane of [viewport, noteViewport])
        pane.addEventListener('scroll', () => {
            if (syncing) return;
            syncing = true;
            (pane === viewport ? noteViewport : viewport).scrollLeft = pane.scrollLeft;
            timeRuler();
            syncing = false;
        });
    const wheel = (e) => {
        if (e.ctrlKey) {
            e.preventDefault();
            zoom.value = String(
                Math.max(
                    Number(zoom.min),
                    Math.min(Number(zoom.max), Number(zoom.value) * Math.exp(-e.deltaY * 0.002)),
                ),
            );
            zoom.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (
            e.currentTarget === noteViewport &&
            document.getElementById('timelineWheel').checked &&
            !e.altKey
        ) {
            e.preventDefault();
            e.currentTarget.scrollLeft += e.deltaY || e.deltaX;
        }
    };
    for (const pane of [viewport, noteViewport])
        pane.addEventListener('wheel', wheel, { passive: false });
    unified.addEventListener('change', () => {
        redraw();
        onPreference(unified.checked);
    });
    new ResizeObserver(timeRuler).observe(viewport);
    new ResizeObserver(sizePanes).observe(stack);
    new ResizeObserver(sizePanes).observe(viewport);
    new ResizeObserver(sizePanes).observe(noteViewport);
    redraw();
    return (ratio) => {
        paneRatio = Math.max(0.15, Math.min(0.85, ratio));
        sizePanes();
    };
}
