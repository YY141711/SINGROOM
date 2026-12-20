import { t as uiText } from './i18n.js';
// SPDX-License-Identifier: GPL-3.0-only
export function introductionKind(settings, version) {
    if (settings.firstRunPending === true) return 'walkthrough';
    return settings.seenReleaseVersion === version ? null : 'release';
}
export const WALKTHROUGH = [
    [uiText('introduction-model.413eefd9d50f'), uiText('introduction-model.6777e4df6267')],
    [uiText('introduction-model.d95f5f320986'), uiText('introduction-model.5d1f4188df4a')],
    [uiText('introduction-model.41ffbd7eb868'), uiText('introduction-model.56a157e39e72')],
    [uiText('introduction-model.a96a82d4311c'), uiText('introduction-model.4ced7e3f05ec')],
    [uiText('introduction-model.68d35c5d9af8'), uiText('introduction-model.fac3df357608')],
];
export const RELEASE_NOTES = [
    [uiText('release.3192.title'), uiText('release.3192.description'), '3.19.2'],
    [uiText('release.3191.title'), uiText('release.3191.description'), '3.19.1'],
    [uiText('release.3190.title'), uiText('release.3190.description'), '3.19.0'],
    [uiText('release.3180.title'), uiText('release.3180.description'), '3.18.0'],
    [uiText('release.3170.browser'), uiText('release.3170.browserText'), '3.17.0'],
    [uiText('release.3160.browser'), uiText('release.3160.browserText'), '3.16.0'],
    [uiText('release.3151.title'), uiText('release.3151.description'), '3.15.1'],
    [uiText('release.3151.ui'), uiText('release.3151.uiText'), '3.15.1'],
    [uiText('release.3150.reading'), uiText('release.3150.readingText'), '3.15.0'],
    [uiText('release.3150.studio'), uiText('release.3150.studioText'), '3.15.0'],
    [uiText('release.3150.end'), uiText('release.3150.endText'), '3.15.0'],
    [uiText('release.3140.title'), uiText('release.3140.description'), '3.14.0'],
    [uiText('release.3130.title'), uiText('release.3130.description'), '3.13.0'],
    [uiText('release.3120.title'), uiText('release.3120.description')],
    [uiText('release.3110.title'), uiText('release.3110.description')],
    [uiText('release.3100.title'), uiText('release.3100.description')],
    [uiText('release.390.title'), uiText('release.390.description')],
    [uiText('release.380.title'), uiText('release.380.description')],
    [uiText('release.370.title'), uiText('release.370.description')],
    [uiText('release.360.title'), uiText('release.360.description')],
    [uiText('release.350.title'), uiText('release.350.description')],
    [uiText('release.340.title'), uiText('release.340.description')],
    [uiText('release.330.title'), uiText('release.330.description')],
    [uiText('release.320.title'), uiText('release.320.description')],
    [uiText('introduction-model.478621735746'), uiText('introduction-model.c1532e690d8d')],
    [uiText('introduction-model.4debd083cdee'), uiText('introduction-model.5e7cc2fbf787')],
    [uiText('introduction-model.244f4456c88d'), uiText('introduction-model.eee56811dfd5')],
    [uiText('introduction-model.33d098878c9f'), uiText('introduction-model.48a8d3309181')],
    [uiText('introduction-model.ed1d09e6200e'), uiText('introduction-model.416f2fba4db4')],
    [uiText('introduction-model.7d328f564a66'), uiText('introduction-model.7df4ce816ae4')],
];
