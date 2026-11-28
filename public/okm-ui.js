import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { splitKaraoke } from './karaoke-data.js';
import { toast } from './shared.js';
export function exportSong(song) {
    try {
        const url = URL.createObjectURL(
                new Blob([JSON.stringify(splitKaraoke(song).karaoke, null, 2)], {
                    type: 'application/json',
                }),
            ),
            a = document.createElement('a');
        a.href = url;
        a.download = 'karaoke.okm';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
        toast(e.message);
    }
}
