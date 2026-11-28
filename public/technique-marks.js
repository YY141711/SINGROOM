// SPDX-License-Identifier: GPL-3.0-only
// Original SINGROOM geometry, not traced from a commercial karaoke icon.
export const TECHNIQUES = {
    scoop: {
        color: '#ffcf65',
        label: 'しゃくり',
        path: [
            [2, 15],
            [7, 15],
            [11, 11],
            [15, 5],
            [18, 3],
        ],
        arrow: true,
    },
    fall: {
        color: '#bd98ff',
        label: 'フォール',
        path: [
            [2, 3],
            [7, 3],
            [11, 7],
            [15, 13],
            [18, 15],
        ],
        arrow: true,
    },
    turn: {
        color: '#64d6cf',
        label: 'こぶし',
        path: [
            [2, 12],
            [5, 4],
            [9, 3],
            [13, 7],
            [12, 12],
            [8, 13],
            [7, 9],
            [11, 7],
            [17, 10],
        ],
    },
    vibrato: {
        color: '#ff8cb6',
        label: 'ビブラート',
        path: [
            [1, 9],
            [4, 3],
            [7, 9],
            [10, 15],
            [13, 9],
            [16, 3],
            [19, 9],
        ],
    },
};
export function markSVG(type) {
    const m = TECHNIQUES[type];
    return m
        ? '<svg class="technique-mark" style="color:' +
              m.color +
              '" viewBox="0 0 20 20" aria-label="' +
              m.label +
              '"><polyline points="' +
              m.path.map((p) => p.join(',')).join(' ') +
              '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '';
}
export function drawTechnique(ctx, type, x, y, color, size = 22) {
    const mark = TECHNIQUES[type];
    if (!mark) return;
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 20, size / 20);
    ctx.shadowColor = mark.color;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#101218f0';
    ctx.beginPath();
    ctx.arc(10, 10, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = mark.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    mark.path.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
    ctx.stroke();
    ctx.font = 'bold 7px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#101218';
    ctx.lineWidth = 3;
    ctx.strokeText?.(mark.label, 10, -3);
    ctx.fillStyle = mark.color;
    ctx.fillText?.(mark.label, 10, -3);
    ctx.restore();
}
