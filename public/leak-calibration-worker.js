// SPDX-License-Identifier: GPL-3.0-only
import { measureLeak } from './leak-calibration.js';

self.onmessage = ({ data: { rate, samples } }) => {
    try {
        self.postMessage({ result: measureLeak(rate, samples) });
    } catch {
        self.postMessage({ error: true });
    }
};
