import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
import { api } from './shared.js';
export async function runJob(payload, onProgress = () => {}, onId = () => {}) {
    const { id } = await api('/api/alignment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    onId(id);
    while (true) {
        const job = await api('/api/alignment/' + id);
        onProgress(job);
        if (job.state === 'done') return job.result;
        if (job.state === 'error' || job.state === 'cancelled')
            throw Error(job.error || uiText('analysis-jobs.28b54cffb4fc'));
        await new Promise((r) => setTimeout(r, 800));
    }
}
