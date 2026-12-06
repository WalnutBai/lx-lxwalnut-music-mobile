import { useLayoutEffect, useState } from 'react';
import type { SubtitleOverlayLayout, Theme } from '../src/types';
import { selectVisualizerSettingsSnapshot, useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { backgroundTuningConfig } from '../src/components/visualizer/tuningRegistry';
import type { VisualizerBackgroundConfig } from '../src/components/visualizer/backgrounds/definition';
import { parseVisualizerFrameRate, setGlobalVisualizerFrameRate, VISUALIZER_FRAME_RATE_STORAGE_KEY } from '../src/utils/frameRateLimiter';
import { usePlaybackStore } from '../src/stores/usePlaybackStore';
import { useGyroSettingsStore } from '../src/stores/useGyroSettingsStore';
import type { FoliaSong } from './playback';
import { createFoliaTypographyBackup, normalizeFoliaTypographyBackup, type FoliaMvResolution, type FoliaSubtitleContent, type FoliaTypographyBackup } from './typography';

export const settingsChannel = 'lx-folia-appearance';
const typographyKey = 'lx_folia_typography';
export const defaultTypography = {
    intensity: 'normal' as Theme['animationIntensity'],
    font: 'sans' as Theme['fontStyle'],
    fontFallbacks: [] as string[],
    uploadedFont: false,
    weight: 0,
    scale: 1,
    subtitleFont: '' as Theme['fontStyle'] | '',
    subtitleFontFallbacks: [] as string[],
    subtitleContent: 'inherit' as FoliaSubtitleContent,
    hideBottomSubtitle: false,
    flatLyrics: false,
    wordColors: [] as NonNullable<Theme['wordColors']>,
    subtitleUploadedFont: false,
    subtitleWeight: 0,
    subtitleScale: 1,
    layout: undefined as SubtitleOverlayLayout | undefined,
    subtitleOpacity: 1,
    subtitleBackground: false,
    upcomingBlur: false,
    harmony: false,
    harmonyBackground: false,
    reducedMotion: false,
    followSystemMotion: false,
    animateStyleSwitch: false,
    staticRendering: false,
    mvResolution: 480 as FoliaMvResolution,
    spectrum: false,
    coverColor: false,
};

export type PlaybackDetails = Pick<FoliaSong, 'trackId' | 'title' | 'artist' | 'album' | 'lines' | 'duration'>;
export function syncFoliaSong(song: PlaybackDetails) {
    const { trackId, title, artist, album, lines, duration } = song;
    usePlaybackStore.setState({
        currentSong: trackId ? {
            id: trackId, name: title ?? '', artists: artist ? [{ id: '', name: artist }] : [],
            album: { id: '', name: album ?? '' }, durationMs: duration * 1000,
            sourceRef: { kind: 'local', mediaId: trackId },
        } : null,
        lyrics: { lines },
        duration,
    });
}
export type Typography = typeof defaultTypography;

declare global {
    interface Window {
        lxFoliaTypography?: (backup: FoliaTypographyBackup) => void;
    }
}

function readStoredTypography(): Partial<Typography> | null {
    try {
        const stored = JSON.parse(localStorage.getItem(typographyKey) ?? 'null');
        return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null;
    } catch {
        return null;
    }
}

export function readFoliaTypographyBackup() {
    const stored = readStoredTypography();
    return stored ? createFoliaTypographyBackup(stored) : null;
}

export function useFoliaTypography() {
    const state = useState<Typography>(() => ({ ...defaultTypography, ...readStoredTypography() }));
    const [, setText] = state;
    useLayoutEffect(() => {
        window.lxFoliaTypography = value => {
            const backup = normalizeFoliaTypographyBackup(value);
            if (!backup) return;
            const local = readStoredTypography();
            const next = { ...defaultTypography, ...local, ...backup.text, layout: backup.text.layout ?? undefined };
            if (JSON.stringify(local) !== JSON.stringify(next)) saveFoliaTypography(next);
            setText(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
        };
        return () => { delete window.lxFoliaTypography; };
    }, [setText]);
    return state;
}

export function saveFoliaTypography(value: Typography) {
    localStorage.setItem(typographyKey, JSON.stringify(value));
}

type Settings = ReturnType<typeof useVisualizerSettingsStore.getState>;
export function getFoliaSettings(settings: Settings) {
    return {
        ...Object.fromEntries(Object.entries(selectVisualizerSettingsSnapshot(settings))
            .filter(([, value]) => typeof value !== 'function')),
        lyricRenderQuality: settings.lyricRenderQuality,
        glowBlurQuantize: settings.glowBlurQuantize,
        keywordColoringEnabled: settings.keywordColoringEnabled,
        urlBackgroundList: settings.urlBackgroundList,
        urlBackgroundSelectedId: settings.urlBackgroundSelectedId,
    };
}

export const selectFoliaGyro = ({ gyroTiltEnabled, gyroTiltGain, gyroTiltPerMode }: ReturnType<typeof useGyroSettingsStore.getState>) =>
    ({ gyroTiltEnabled, gyroTiltGain, gyroTiltPerMode });

export function applyFoliaFrameRate() {
    const stored = localStorage.getItem(VISUALIZER_FRAME_RATE_STORAGE_KEY);
    const rate = stored === null ? 30 : parseVisualizerFrameRate(stored);
    useVisualizerSettingsStore.setState({ visualizerFrameRate: rate });
    setGlobalVisualizerFrameRate(rate);
}

export function getFoliaBackground(settings: Settings): VisualizerBackgroundConfig {
    return {
        ...backgroundTuningConfig(settings as unknown as Record<string, unknown>),
        mode: settings.visualizerBackgroundMode,
        url: { items: settings.urlBackgroundList, selectedId: settings.urlBackgroundSelectedId },
        common: {
            opacity: settings.backgroundOpacity,
            disableVignette: settings.disableVisualizerVignette,
            disableGeometricBackground: settings.disableVisualizerGeometricBackground,
        },
    };
}
