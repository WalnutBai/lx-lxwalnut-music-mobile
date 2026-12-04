import React, { Suspense, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../src/i18n/config';
import { buildBuiltinDualTheme } from '../src/hooks/themeControllerState';
import { getVisualizerRegistryEntry } from '../src/components/visualizer/registry';
import { getVisualizerModeLabel } from '../src/utils/visualizerModeLabel';
import { getVisualizerBackgroundRegistryEntry, getVisualizerBackgroundModeLabel } from '../src/components/visualizer/backgrounds/registry';
import { backgroundTuningActions, collectVisualizerTunings, getVisualizerTuning } from '../src/components/visualizer/tuningRegistry';
import SubtitleOverlayRowsSetting from '../src/components/visualizer/window/SubtitleOverlayRowsSetting';
import GyroTiltSettingsCard from '../src/components/visualizer/backgrounds/GyroTiltSettingsCard';
import { useGyroSettingsStore } from '../src/stores/useGyroSettingsStore';
import { useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { LYRIC_RENDER_SCALES, LYRIC_ANTIALIAS_MODES, DEFAULT_LYRIC_RENDER_QUALITY } from '../src/utils/lyricRenderQuality';
import { VISUALIZER_FRAME_RATE_OPTIONS } from '../src/utils/frameRateLimiter';
import type { VisualizerBackgroundMode } from '../src/types';
import { PlayerState } from '../src/types';
import { usePlaybackStore } from '../src/stores/usePlaybackStore';
import { uploadAndRegisterLyricsFont } from '../src/services/customLyricsFont';
import { FOLIA_MODES, isFoliaExternalPage, type FoliaMode } from './playback';
import { defaultTypography, getFoliaBackground, getFoliaSettings, readFoliaTypographyBackup, saveFoliaTypography, selectFoliaGyro, settingsChannel, syncFoliaSong, type PlaybackDetails, useFoliaTypography } from './preferences';
import { createFoliaTypographyBackup, foliaFontFallbacks, FOLIA_MV_RESOLUTIONS, type FoliaSubtitleContent } from './typography';
import { useFoliaAssets } from './assets';
import './settings.css';

type SettingsState = { mode: 'native' | FoliaMode; random: boolean; pool: FoliaMode[]; isDaylight: boolean; translation: boolean; romanization: boolean };
declare global {
    interface Window {
        lxFoliaSettings?: (state: SettingsState) => void;
        lxFoliaSpectrumPermission?: (granted: boolean) => void;
        lxFoliaEditorSong?: (song: PlaybackDetails) => void;
        lxFoliaEditorClock?: (time: number, playing: boolean) => void;
    }
}
const tabs = ['样式', '背景', '文字', '性能'] as const;
const backgrounds = ['latent', 'common', 'monet', 'nomand', 'sora', 'particles', 'sonic', 'mv', 'url'] as const;
function post(message: object) {
    window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}
function Choice<T extends string | number>({ label, value, choices, change, name }: {
    label: string; value: T; choices: readonly T[]; change: (value: T) => void; name?: (value: T) => string;
}) {
    return <label className="lx-row">{label}<select value={value} onChange={event => {
        const next = choices.find(item => String(item) === event.target.value);
        if (next !== undefined) change(next);
    }}>{choices.map(item => <option key={item} value={item}>{name?.(item) ?? item}</option>)}</select></label>;
}
function Range({ label, value, min, max, step, change, disabled }: {
    label: string; value: number; min: number; max: number; step: number; change: (value: number) => void; disabled?: boolean;
}) {
    return <label className="lx-row">{label}<span>{value}</span>
        <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => change(e.target.valueAsNumber)} />
    </label>;
}
function FontFallbacks({ label, values, change }: { label: string; values: string[]; change: (values: string[]) => void }) {
    const stored = values.join(', ');
    return <label className="lx-row">{label}<input type="text" key={stored} defaultValue={stored}
        placeholder="最多两种，用逗号分隔" maxLength={132}
        onBlur={event => {
            const next = foliaFontFallbacks(event.currentTarget.value.split(/[,，]/));
            event.currentTarget.value = next.join(', ');
            change(next);
        }} /></label>;
}
const Toggle = ({ label, checked, change }: { label: string; checked: boolean; change: (checked: boolean) => void }) =>
    <label className="lx-row">{label}<input type="checkbox" checked={checked} onChange={e => change(e.target.checked)} /></label>;
const fonts = ['sans', 'serif', 'mono'] as const;
const fontName = (font: string) => ({ sans: '无衬线', serif: '衬线', mono: '等宽', '': '跟随主歌词' })[font] ?? font;
const subtitleOptions: Record<FoliaSubtitleContent, string> = {
    inherit: '跟随歌词设置', translation: '翻译', romanization: '罗马音', both: '翻译和罗马音', none: '关闭',
};

export default function Settings() {
    const [state, setState] = useState<SettingsState>();
    const [tab, setTab] = useState<typeof tabs[number]>('样式');
    const settings = useVisualizerSettingsStore();
    const gyro = useGyroSettingsStore();
    const [text, setText] = useFoliaTypography();
    const assets = useFoliaAssets();
    const [fontError, setFontError] = useState('');
    const [urlError, setUrlError] = useState(false);
    const assetStamp = JSON.stringify([assets.storedMonetBackgroundImage?.id, assets.storedMonetPortraitImage?.id,
        assets.storedCappellaAvatarPack.map(item => item.id), assets.storedCappellaEmojiPack.map(item => item.id), assets.font]);
    const { t } = useTranslation();
    const baseTheme = useMemo(() => buildBuiltinDualTheme(), []);
    const theme = state?.isDaylight ? baseTheme.light : baseTheme.dark;
    useLayoutEffect(() => {
        window.lxFoliaSettings = setState;
        window.lxFoliaEditorSong = syncFoliaSong;
        window.lxFoliaEditorClock = (time, playing) => {
            usePlaybackStore.getState().setPlayerState(playing ? PlayerState.PLAYING : PlayerState.PAUSED);
            window.dispatchEvent(new CustomEvent('kinetic:time', { detail: { time } }));
        };
        const seek = (event: Event) => post({ type: 'editor-seek', time: (event as CustomEvent).detail?.time });
        const play = (event: Event) => post({ type: 'editor-playing', playing: (event as CustomEvent).detail?.playing });
        window.addEventListener('kinetic:seek', seek);
        window.addEventListener('kinetic:toggle-play', play);
        void i18n.changeLanguage('zh-CN');
        post({ type: 'settings-ready', typography: readFoliaTypographyBackup() });
        return () => {
            delete window.lxFoliaSettings;
            delete window.lxFoliaEditorSong;
            delete window.lxFoliaEditorClock;
            window.removeEventListener('kinetic:seek', seek);
            window.removeEventListener('kinetic:toggle-play', play);
        };
    }, []);
    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        const publish = () => channel.postMessage({ settings: getFoliaSettings(useVisualizerSettingsStore.getState()), text, gyro: selectFoliaGyro(gyro) });
        channel.onmessage = event => { if (event.data === 'request') publish(); };
        publish();
        return () => channel.close();
    }, [settings, text, gyro]);
    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        channel.postMessage('assets');
        channel.close();
    }, [assetStamp]);

    const updateText = (patch: Partial<typeof text>) => {
        const next = { ...text, ...patch };
        saveFoliaTypography(next);
        setText(next);
        const typography = createFoliaTypographyBackup(next);
        if (JSON.stringify(typography) !== JSON.stringify(createFoliaTypographyBackup(text))) {
            post({ type: 'settings-typography', typography });
        }
    };
    useEffect(() => {
        window.lxFoliaSpectrumPermission = spectrum => updateText({ spectrum });
        return () => { delete window.lxFoliaSpectrumPermission; };
    }, [text]);
    if (!state) return null;
    const savedBackground = getFoliaBackground(settings);
    const config = { ...savedBackground, customImage: assets.monetBackgroundImage,
        common: { ...savedBackground.common, useCoverColorBg: text.coverColor } };
    const mode = state.mode;
    const entry = mode === 'native' ? null : getVisualizerRegistryEntry(mode);
    const tuner = entry && getVisualizerTuning(entry.mode);
    const actions = settings as unknown as Record<string, any>;
    const tuning = tuner?.read(collectVisualizerTunings(actions));
    const palette = text.wordColors.map(({ word, color }) => `${word} ${color}`).join('\n');
    const background = getVisualizerBackgroundRegistryEntry(config.mode ?? 'latent');
    const setPool = (pool: FoliaMode[]) => {
        if (!pool.length) return;
        setState({ ...state, pool });
        post({ type: 'settings-pool', pool });
    };
    const bgActions = {
        common: {
            onCoverColorChange: (coverColor: boolean) => updateText({ coverColor }),
            onOpacityChange: settings.handleSetBackgroundOpacity,
            onDisableVignetteChange: settings.handleToggleDisableVisualizerVignette,
            onDisableGeometricChange: settings.handleToggleDisableVisualizerGeometricBackground,
        },
        url: {
            onAdd: (item: Parameters<typeof settings.handleAddUrlBackgroundItem>[0]) => {
                const valid = isFoliaExternalPage(item.url);
                setUrlError(!valid);
                if (valid) settings.handleAddUrlBackgroundItem(item);
            },
            onUpdate: (id: string, patch: Parameters<typeof settings.handleUpdateUrlBackgroundItem>[1]) => {
                const valid = patch.url === undefined || isFoliaExternalPage(patch.url);
                setUrlError(!valid);
                if (valid) settings.handleUpdateUrlBackgroundItem(id, patch);
            },
            onDelete: settings.handleDeleteUrlBackgroundItem,
            onSelect: (id: string | null) => {
                if (id === null || useVisualizerSettingsStore.getState().urlBackgroundList.some(item => item.id === id)) {
                    settings.handleSetUrlBackgroundSelectedId(id);
                    setUrlError(false);
                }
            },
        },
        customImage: {
            onUpload: settings.handleUploadMonetBackgroundImage,
            onClear: settings.handleClearMonetBackgroundImage,
            isLoading: assets.isLoadingMonetBackgroundImage,
        },
        ...backgroundTuningActions(actions),
    };
    const panel = { t, theme: { ...theme, animationIntensity: text.intensity }, isDaylight: state.isDaylight,
        controlCardBg: 'var(--st-card)', rangeInputClass: 'w-full' };
    const reset = () => {
        switch (tab) {
            case '样式':
                if (state.random) {
                    setPool([...FOLIA_MODES]);
                    break;
                }
                updateText({ intensity: defaultTypography.intensity });
                if (tuner?.settingsResetterKey) actions[tuner.settingsResetterKey]?.();
                if (mode === 'classic') post({ type: 'settings-classic-rotation', enabled: useVisualizerSettingsStore.getState().classicTuning.enableWordRotation });
                break;
            case '背景':
                background.resetSettings?.(bgActions);
                if (background.mode === 'mv') updateText({ mvResolution: defaultTypography.mvResolution });
                break;
            case '文字':
                updateText({ ...defaultTypography, intensity: text.intensity, reducedMotion: text.reducedMotion,
                    followSystemMotion: text.followSystemMotion, animateStyleSwitch: text.animateStyleSwitch, staticRendering: text.staticRendering,
                    mvResolution: text.mvResolution, spectrum: text.spectrum, coverColor: text.coverColor });
                settings.handleSetVisualizerOpacity(1);
                break;
            case '性能':
                settings.handleSetVisualizerFrameRate(30);
                settings.handleSetLyricRenderQuality(DEFAULT_LYRIC_RENDER_QUALITY);
                settings.handleToggleGlowBlurQuantize(false);
                updateText({ reducedMotion: false, followSystemMotion: false, animateStyleSwitch: false, staticRendering: false });
                break;
        }
    };
    return <main className={`lx-settings ${state.isDaylight ? 'lx-light' : ''}`}>
        <nav aria-label="Folia 设置分类">{tabs.map(item =>
            <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</nav>
        <section aria-label={tab}>
            <button type="button" className="lx-reset" onClick={reset}>恢复本页默认</button>
            {tab === '样式' && <>
                <Choice label="歌词样式" choices={['native', 'random', ...FOLIA_MODES] as const} value={state.random ? 'random' : mode}
                    name={id => id === 'native' ? '原生' : id === 'random' ? '随机' : getVisualizerModeLabel(id, t)}
                    change={id => {
                        setState({ ...state, mode: id === 'random' ? mode : id, random: id === 'random' });
                        post({ type: 'settings-mode', mode: id });
                    }} />
                <div className="lx-row"><span className="lx-row-label">动效强度</span>
                    <div className="lx-segments" role="group" aria-label="动效强度">
                        {(['calm', 'normal', 'chaotic'] as const).map(intensity =>
                            <button key={intensity} type="button" aria-pressed={text.intensity === intensity}
                                onClick={() => updateText({ intensity })}>{t(`animation.${intensity}`)}</button>)}
                    </div>
                </div>
                {state.random && <details><summary>随机候选 · {state.pool.length}/{FOLIA_MODES.length}</summary>
                    <p>正在使用 {mode === 'native' ? '原生歌词' : getVisualizerModeLabel(mode, t)}</p>
                    <button type="button" className="lx-action" onClick={() => setPool([...FOLIA_MODES])}>全选</button>
                    {FOLIA_MODES.map(id => <Toggle key={id} label={getVisualizerModeLabel(id, t)} checked={state.pool.includes(id)} change={on => {
                        const pool = on ? [...state.pool, id] : state.pool.filter(item => item !== id);
                        setPool(pool);
                    }} />)}
                </details>}
                {mode === 'machi' && <button type="button" className="lx-action" onClick={() => {
                    const channel = new BroadcastChannel(settingsChannel);
                    channel.postMessage('machi-camera');
                    channel.close();
                    post({ type: 'settings-machi-camera' });
                }}>打开町景取景条</button>}
                <Suspense fallback={null}>{entry?.renderSettingsPanel?.({ ...panel, settings: { ...settings, ...assets },
                    tuning: mode === 'monet' ? { ...settings.monetTuning, keywordColoringEnabled: settings.keywordColoringEnabled } : tuning,
                    onTuningChange: patch => {
                        if (mode === 'monet' && typeof patch.keywordColoringEnabled === 'boolean') {
                            settings.handleSetKeywordColoringEnabled(patch.keywordColoringEnabled);
                        }
                        if (tuner) actions[tuner.settingsSetterKey]?.(patch);
                        if (mode === 'classic' && typeof patch.enableWordRotation === 'boolean') {
                            post({ type: 'settings-classic-rotation', enabled: patch.enableWordRotation });
                        }
                    } })}</Suspense>
            </>}
            {tab === '背景' && <>
                <Choice<VisualizerBackgroundMode> label="背景类型" value={config.mode ?? 'latent'} choices={backgrounds}
                    name={id => getVisualizerBackgroundModeLabel(id, t)} change={settings.handleSetVisualizerBackgroundMode} />
                {entry?.background === false && <p>此样式使用自带背景</p>}
                <Toggle label="音频响应（适用的样式和背景）" checked={text.spectrum} change={enabled => {
                    if (enabled) post({ type: 'settings-spectrum-permission' });
                    else updateText({ spectrum: false });
                }} />
                {background.mode === 'mv' ? <>
                    <Choice label="MV 首选清晰度" value={text.mvResolution} choices={FOLIA_MV_RESOLUTIONS}
                        name={value => `${value}p`} change={mvResolution => updateText({ mvResolution })} />
                    <p>清晰度取决于音源可用档位。MV 静音播放并跟随歌曲进度。</p>
                </> :
                    <Suspense fallback={null}>{background.renderSettingsPanel?.({ ...panel, config, actions: bgActions })}</Suspense>}
                {background.mode === 'url' && urlError && <p role="alert">网页背景需要有效的 HTTPS 地址。</p>}
                {(mode === 'machi' || background.mode === 'particles' || background.mode === 'sonic') &&
                    <GyroTiltSettingsCard t={t} />}
            </>}
            {tab === '文字' && <>
                <h3>主歌词</h3>
                <Choice label="字体" value={text.font} choices={fonts} name={fontName} change={font => updateText({ font })} />
                <label className="lx-row">导入字体<input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    if (!file) return;
                    void uploadAndRegisterLyricsFont(file).then(({ meta }) => {
                        assets.setFont(meta.family);
                        setFontError('');
                    }).catch(error => setFontError(String(error)));
                }} /></label>
                {fontError && <p role="status">{fontError}</p>}
                {assets.font && <Toggle label="主歌词使用导入字体" checked={text.uploadedFont} change={uploadedFont => updateText({ uploadedFont })} />}
                <FontFallbacks label="主歌词回退字体" values={text.fontFallbacks} change={fontFallbacks => updateText({ fontFallbacks })} />
                {entry?.ownFontSizeNoticeKey && <p>{t(entry.ownFontSizeNoticeKey)}</p>}
                <Range label="字号倍率" value={text.scale} min={0.5} max={2} step={0.05} disabled={!!entry?.ownFontSizeNoticeKey && !state.random} change={scale => updateText({ scale })} />
                <Toggle label="主歌词自动字重" checked={!text.weight} change={automatic => updateText({ weight: automatic ? 0 : 400 })} />
                {text.weight > 0 && <Range label="主歌词字重" value={text.weight} min={100} max={900} step={10} change={weight => updateText({ weight })} />}
                <Range label="歌词画面透明度" value={settings.visualizerOpacity} min={0.2} max={1} step={0.05} change={settings.handleSetVisualizerOpacity} />
                <Toggle label="扁平化歌词" checked={text.flatLyrics} change={flatLyrics => updateText({ flatLyrics })} />
                <Toggle label="关键词着色" checked={settings.keywordColoringEnabled} change={settings.handleSetKeywordColoringEnabled} />
                <label className="lx-row lx-palette">关键词配色
                    <textarea key={palette} defaultValue={palette} rows={3} maxLength={960}
                        placeholder="每行一项，如 雨爱 #ff88cc"
                        onBlur={event => {
                            const wordColors = event.currentTarget.value.split(/\r?\n/).flatMap(line => {
                                const match = /^(.*?)\s+(#[\da-f]{6})$/i.exec(line.trim());
                                return match ? [{ word: match[1], color: match[2] }] : [];
                            });
                            const normalized = createFoliaTypographyBackup({ wordColors }).text.wordColors;
                            event.currentTarget.value = normalized.map(({ word, color }) => `${word} ${color}`).join('\n');
                            updateText({ wordColors: normalized });
                        }} />
                </label>
                <h3>字幕</h3>
                <Toggle label="显示翻译" checked={Boolean(state.translation)} change={translation => {
                    setState({ ...state, translation });
                    post({ type: 'settings-subtitles', translation, romanization: Boolean(state.romanization) });
                }} />
                <Toggle label="显示罗马音" checked={Boolean(state.romanization)} change={romanization => {
                    setState({ ...state, romanization });
                    post({ type: 'settings-subtitles', translation: Boolean(state.translation), romanization });
                }} />
                <Choice label="字幕字体" value={text.subtitleFont} choices={['', ...fonts]} name={fontName}
                    change={subtitleFont => updateText({ subtitleFont })} />
                {assets.font && <Toggle label="字幕使用导入字体" checked={text.subtitleUploadedFont}
                    change={subtitleUploadedFont => updateText({ subtitleUploadedFont })} />}
                <Range label="字幕字号倍率" value={text.subtitleScale} min={0.5} max={2} step={0.05} change={subtitleScale => updateText({ subtitleScale })} />
                <FontFallbacks label="字幕回退字体" values={text.subtitleFontFallbacks} change={subtitleFontFallbacks => updateText({ subtitleFontFallbacks })} />
                <Toggle label="字幕自动字重" checked={!text.subtitleWeight} change={automatic => updateText({ subtitleWeight: automatic ? 0 : 400 })} />
                {text.subtitleWeight > 0 && <Range label="字幕字重" value={text.subtitleWeight} min={100} max={900} step={10}
                    change={subtitleWeight => updateText({ subtitleWeight })} />}
                <Choice label="样式内副字幕" value={text.subtitleContent} choices={Object.keys(subtitleOptions) as FoliaSubtitleContent[]}
                    name={value => subtitleOptions[value]} change={subtitleContent => updateText({ subtitleContent })} />
                <Toggle label="隐藏底部字幕" checked={text.hideBottomSubtitle}
                    change={hideBottomSubtitle => updateText({ hideBottomSubtitle })} />
                <SubtitleOverlayRowsSetting layout={text.layout ?? 'current+translation'} onChange={layout => updateText({ layout })} t={t} />
                <Range label="字幕透明度" value={text.subtitleOpacity} min={0.2} max={1} step={0.05}
                    change={subtitleOpacity => updateText({ subtitleOpacity })} />
                <Toggle label="字幕底色" checked={text.subtitleBackground} change={subtitleBackground => updateText({ subtitleBackground })} />
                <Toggle label="即将播放的歌词虚化" checked={text.upcomingBlur} change={upcomingBlur => updateText({ upcomingBlur })} />
                <Toggle label="显示和声字幕" checked={text.harmony} change={harmony => updateText({ harmony })} />
                {text.harmony && <p>和声字幕需要歌词源提供独立和声轨，普通 LRC 歌词仅显示主歌词。</p>}
                {text.harmony && <Toggle label="和声字幕底色" checked={text.harmonyBackground}
                    change={harmonyBackground => updateText({ harmonyBackground })} />}
            </>}
            {tab === '性能' && <>
                <Choice label="渲染帧率" value={settings.visualizerFrameRate} choices={[...VISUALIZER_FRAME_RATE_OPTIONS, 'off']}
                    name={rate => rate === 'off' ? '不限帧' : `${rate} 帧`} change={settings.handleSetVisualizerFrameRate} />
                <Choice label="渲染倍率" value={settings.lyricRenderQuality.scale} choices={LYRIC_RENDER_SCALES}
                    name={scale => `${Math.round(scale * 100)}%`} change={scale => settings.handleSetLyricRenderQuality({ scale })} />
                <Choice label="抗锯齿" value={settings.lyricRenderQuality.antialias} choices={LYRIC_ANTIALIAS_MODES}
                    name={id => ({ auto: '自动', on: '开启', off: '关闭' })[id]} change={antialias => settings.handleSetLyricRenderQuality({ antialias })} />
                <Toggle label="减少动效" checked={text.reducedMotion} change={reducedMotion => updateText({ reducedMotion })} />
                <Toggle label="跟随系统减少动效" checked={text.followSystemMotion} change={followSystemMotion => updateText({ followSystemMotion })} />
                <Toggle label="切换样式和背景时淡入淡出" checked={text.animateStyleSwitch} change={animateStyleSwitch => updateText({ animateStyleSwitch })} />
                <Toggle label="静态渲染" checked={text.staticRendering} change={staticRendering => updateText({ staticRendering })} />
                <Toggle label="优化辉光渲染" checked={settings.glowBlurQuantize} change={settings.handleToggleGlowBlurQuantize} />
            </>}
        </section>
    </main>;
}
