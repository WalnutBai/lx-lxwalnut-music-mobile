import { useEffect, useMemo, useState } from 'react';
import { useVisualizerAssetStore } from '../src/stores/useVisualizerAssetStore';
import { getMonetBackgroundImage } from '../src/services/monetBackgroundImage';
import { getMonetPortraitImage } from '../src/services/monetPortraitImage';
import { getCustomCappellaAvatar } from '../src/services/cappellaAvatarPack';
import { getCustomCappellaEmojiPack } from '../src/services/cappellaEmojiPack';
import { getStoredUploadedLyricsFont, registerUploadedLyricsFont } from '../src/services/customLyricsFont';
import { settingsChannel } from './preferences';

function useImageUrls<T extends { id: string; name: string; blob: Blob }>(stored: T[]) {
    const [images, setImages] = useState<{ id: string; name: string; url: string }[]>([]);
    useEffect(() => {
        const next = stored.map(({ id, name, blob }) => ({ id, name, url: URL.createObjectURL(blob) }));
        setImages(next);
        return () => next.forEach(item => URL.revokeObjectURL(item.url));
    }, [stored]);
    return images;
}

export function useFoliaAssets() {
    const assets = useVisualizerAssetStore();
    const [font, setFont] = useState<string>();
    useEffect(() => {
        let mounted = true;
        let loadId = 0;
        const load = async () => {
            const request = ++loadId;
            const [background, portrait, avatars, emoji, storedFont] = await Promise.all([
                getMonetBackgroundImage().catch(() => null), getMonetPortraitImage().catch(() => null),
                getCustomCappellaAvatar().catch(() => []), getCustomCappellaEmojiPack().catch(() => []),
                getStoredUploadedLyricsFont().catch(() => null),
            ]);
            const custom = storedFont && await registerUploadedLyricsFont(storedFont).catch(() => null);
            if (!mounted || request !== loadId) return;
            setFont(custom?.family);
            useVisualizerAssetStore.setState({
                storedMonetBackgroundImage: background, storedMonetPortraitImage: portrait,
                storedCappellaAvatarPack: avatars, storedCappellaEmojiPack: emoji,
                isLoadingMonetBackgroundImage: false, isLoadingMonetPortraitImage: false,
                isLoadingCappellaCustomAvatarPack: false, isLoadingCappellaCustomEmojiPack: false,
            });
        };
        const channel = new BroadcastChannel(settingsChannel);
        channel.onmessage = event => { if (event.data === 'assets') void load(); };
        void load();
        return () => { mounted = false; channel.close(); };
    }, []);

    const backgroundImages = useMemo(() => assets.storedMonetBackgroundImage ? [assets.storedMonetBackgroundImage] : [], [assets.storedMonetBackgroundImage]);
    const portraitImages = useMemo(() => assets.storedMonetPortraitImage ? [assets.storedMonetPortraitImage] : [], [assets.storedMonetPortraitImage]);
    const [monetBackgroundImage] = useImageUrls(backgroundImages);
    const [monetPortraitImage] = useImageUrls(portraitImages);
    const cappellaCustomAvatarImages = useImageUrls(assets.storedCappellaAvatarPack);
    const cappellaCustomEmojiImages = useImageUrls(assets.storedCappellaEmojiPack);
    return { ...assets, font, setFont, monetBackgroundImage: monetBackgroundImage ?? null,
        monetPortraitImage: monetPortraitImage ?? null, cappellaCustomAvatarImages, cappellaCustomEmojiImages };
}
