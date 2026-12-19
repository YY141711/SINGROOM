// SPDX-License-Identifier: GPL-3.0-only
// UI VM tests keep real message lookup while mocking browser dependencies.
import vm from 'node:vm';
import { t } from '../../public/i18n.js';
import { markManualNotes } from '../../public/melody-reference.js';

export default {
    ...vm,
    createContext(context, options) {
        context.uiText ??= t;
        context.markManualNotes ??= markManualNotes;
        return vm.createContext(context, options);
    },
    runInNewContext(code, context = {}, options) {
        context.uiText ??= t;
        context.markManualNotes ??= markManualNotes;
        return vm.runInNewContext(code, context, options);
    },
};
