import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { commandPinyinPlugin } from '../dev/pinyin/commandPinyinPlugin.mjs';
import { traditionalLocalePlugin } from '../dev/i18n/traditionalLocalePlugin.mjs';
import { icuFoliaDataPlugin } from '../dev/icuFolia/icuFoliaDataPlugin.mjs';
import { nebbiaStrokesPlugin } from '../dev/nebbia/nebbiaStrokesPlugin.mjs';
import foliaPackage from '../package.json' with { type: 'json' };

const revision = 'fe2f2a86a1ffba669f3964555550beacb9bb0140';

export default defineConfig({
    publicDir: 'lx-folia/public',
    build: { rollupOptions: { input: resolve('lx-folia/index.html') } },
    resolve: { alias: { '@': resolve('src') } },
    plugins: [
        commandPinyinPlugin(), traditionalLocalePlugin(), icuFoliaDataPlugin(), nebbiaStrokesPlugin(),
        {
            name: 'lx-folia-renderer-adapters',
            enforce: 'pre',
            transform(code, id) {
                if (id.endsWith('/visualizer/VisualizerRenderer.tsx')) {
                    const props = 'animateStyleSwitch?: boolean;';
                    const renderer = '({ mode, animateStyleSwitch = false, ...props })';
                    const suspenseEnd = '            </React.Suspense>';
                    if (![props, renderer, suspenseEnd].every(part => code.includes(part))) {
                        return this.error('Folia renderer first-frame boundary changed');
                    }
                    return code.replace(props, props + '\n    lxFirstFrame?: React.ReactNode;')
                        .replace(renderer, '({ mode, animateStyleSwitch = false, lxFirstFrame, ...props })')
                        .replace(suspenseEnd, '                {lxFirstFrame}\n' + suspenseEnd);
                }
                if (id.endsWith('/visualizer/classic/Visualizer.tsx')) {
                    const variants = 'const layoutVariants = buildGlowWordLayoutVariants(theme.animationIntensity, resolvedClassicTuning.enableWordRotation);';
                    const breathing = '}, [resolvedClassicTuning.breathingFloatMultiplier, theme.animationIntensity]);';
                    const area = 'ref={lyricAreaRef}';
                    const line = 'className={`flex flex-wrap w-full max-w-6xl content-center';
                    if (![variants, breathing, area, line].every(part => code.includes(part))) {
                        return this.error('Folia classic layout changed');
                    }
                    return code.replace(variants, `const wordRotation = resolvedClassicTuning.enableWordRotation;
    const previousWordRotation = useRef(wordRotation);
    const snapRotation = previousWordRotation.current !== wordRotation;
    React.useLayoutEffect(() => { previousWordRotation.current = wordRotation; }, [wordRotation]);
    const layoutVariants = buildGlowWordLayoutVariants(theme.animationIntensity, wordRotation, snapRotation);`)
                        .replace(breathing, breathing + '\n    const viewportFit = useClassicViewportFit(activeLine?.startTime, lyricAreaRef, wordConfigs, viewportWidth, viewportHeight, lyricContainerFloat?.animate);')
                        .replace(area, area + '\n                transformTemplate={viewportFit}')
                        .replace(line, line + ' relative')
                        .replace(/^/, "import { useClassicViewportFit } from '../../../../lx-folia/useClassicViewportFit';\n");
                }
                if (id.endsWith('/visualizer/glowWordVariants.ts')) {
                    const rotation = '    enableWordRotation = true,';
                    const waiting = 'transition: { duration: 0.4 }';
                    const active = 'opacity: { duration: 0.1 }';
                    const passed = 'duration: 5,';
                    if (![rotation, waiting, active, passed].every(part => code.includes(part))) {
                        return this.error('Folia word rotation transitions changed');
                    }
                    // A switch updates the angle now while playback keeps its normal transitions.
                    return code.replace(rotation, rotation + '\n    snapRotation = false,')
                        .replace(waiting, 'transition: { duration: 0.4, ...(snapRotation ? { rotate: { duration: 0 } } : {}) }')
                        .replace(active, active + ',\n            ...(snapRotation ? { rotate: { duration: 0 } } : {})')
                        .replace(passed, 'duration: snapRotation ? 0 : 5,');
                }
                if (id.endsWith('/visualizer/GlowWord.tsx') || id.endsWith('/visualizer/partita/PartitaChunk.tsx')) {
                    const listener = /    useMotionValueEvent\(currentTime, 'change', \(latest: number\) => \{([\s\S]*?)        if \(newStatus !== (\w+)\) (\w+)\(newStatus\);\s*\}\);/;
                    const match = code.match(listener);
                    if (!match) return this.error('Folia lyric timing listener changed');
                    const [original, resolveStatus, state, setState] = match;
                    const initializer = `    const [${state}, ${setState}] = useState<'waiting' | 'active' | 'passed'>('waiting');`;
                    if (!code.includes(initializer)) return this.error('Folia lyric timing initializer changed');
                    // A paused song has no clock events after the current words mount.
                    return code.replace(initializer, '').replace(original, `    const statusAt = (latest: number) => {${resolveStatus}        return newStatus;
    };
    const [${state}, ${setState}] = useState(() => statusAt(currentTime.get()));
    useMotionValueEvent(currentTime, 'change', (latest: number) => {
        const nextStatus = statusAt(latest);
        if (nextStatus !== ${state}) ${setState}(nextStatus);
    });`);
                }
                // LX supplies a decoded image or null so Paper Shader never starts its own unchecked cover load.
                if (id.endsWith('/backgrounds/nomand/entry.tsx')) {
                    const source = 'resolveNomandSourceUrl(fullCover(coverUrl), config?.customImage, { ...DEFAULT_NOMAND_BACKGROUND_TUNING, ...config?.nomand?.tuning }) ?? null';
                    const layer = 'coverUrl={fullCover(coverUrl)}';
                    if (!code.includes(source) || !code.includes(layer)) this.error('Folia Nomand registry changed');
                    return code.replace(source, `config?.lxNomandImage === undefined ? ${source} : config.lxNomandImage?.src ?? null`)
                        .replace(layer, layer + '\n            loadedImage={config?.lxNomandImage}');
                }
                if (id.endsWith('/backgrounds/nomand/NomandBackgroundLayer.tsx')) {
                    const source = 'const sourceUrl = resolveNomandSourceUrl(coverUrl, monetBackgroundImage, tuning);';
                    if (!code.includes(source) || !code.includes('image: sourceUrl,')) this.error('Folia Nomand image loader changed');
                    return code.replace('interface NomandBackgroundLayerProps {', 'interface NomandBackgroundLayerProps {\n    loadedImage?: HTMLImageElement | null;')
                        .replace('    tuning: tuningOverride,', '    loadedImage,\n    tuning: tuningOverride,')
                        .replace(source, 'const sourceUrl = loadedImage === undefined ? resolveNomandSourceUrl(coverUrl, monetBackgroundImage, tuning) : loadedImage?.src;')
                        .replace('image: sourceUrl,', 'image: loadedImage ?? sourceUrl,');
                }
                if (!id.endsWith('/backgrounds/VisualizerBackgroundRenderer.tsx')) return;
                const background = '{getVisualizerBackgroundRegistryEntry(mode).render(props)}';
                if (!code.includes(background)) this.error('Folia background renderer changed');
                return code.replace(background, `<div data-lx-folia-backdrop style={{ display: 'contents' }}>${background}</div>`);
            },
        },
        react(),
    ],
    worker: { format: 'es' },
    define: Object.fromEntries(Object.entries({
        __COMMIT_HASH__: revision,
        __GIT_BRANCH__: 'lx-renderer',
        __BUILD_REPO__: 'Folia-CE/folia-sonnet',
        __BUILD_COMMIT__: revision,
        __BUILD_KIND__: 'embedded',
        __BUILD_HOST__: 'android',
        __APP_VERSION__: foliaPackage.version,
        __APP_VERSION_LABEL__: foliaPackage.version,
        __APP_RELEASE_CHANNEL__: 'development',
        __DOCKER_STACK_VERSION__: '',
    }).map(([key, value]) => [key, JSON.stringify(value)])),
});
