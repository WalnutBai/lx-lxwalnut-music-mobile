import { useLayoutEffect, useState, type RefObject } from 'react';
import { getGlowWordReach, type GlowWordPose } from '../src/components/visualizer/glowWordOverlap';
import { OVERLAP_FIT_LINE_ATTRIBUTE } from '../src/components/visualizer/useOverlapFit';

interface PositionedWord extends GlowWordPose {
    x: number;
    y: number;
}

// Framer Motion springs can briefly exceed their target scale.
const WORD_SCALE_HEADROOM = 1.06;
const VIEWPORT_INSET = 8;

export function useClassicViewportFit(
    lineKey: number | undefined,
    areaRef: RefObject<HTMLElement | null>,
    words: readonly PositionedWord[],
    viewportWidth: number,
    viewportHeight: number,
    breathing?: { y: number[]; scale: number[] },
) {
    const [fit, setFit] = useState('');

    useLayoutEffect(() => {
        const area = areaRef.current;
        const viewport = area?.offsetParent;
        if (!area || !(viewport instanceof HTMLElement) || lineKey == null) return;
        const line = area.querySelector<HTMLElement>(`[${OVERLAP_FIT_LINE_ATTRIBUTE}="${lineKey}"]`);
        if (!line || !words.length || line.children.length !== words.length) return;

        const wordBoxes = Array.from(line.children);
        const measure = () => {
            // Measure layout boxes. Measuring transformed pixels would depend on which word is lit.
            let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
            const centerX = area.offsetWidth / 2;
            const centerY = area.offsetHeight / 2;
            for (const [index, pose] of words.entries()) {
                const box = wordBoxes[index] as HTMLElement;
                const halfWidth = box.offsetWidth / 2;
                const halfHeight = box.offsetHeight / 2;
                const x = line.offsetLeft + box.offsetLeft + halfWidth + pose.x - centerX;
                const y = line.offsetTop + box.offsetTop + halfHeight + pose.y - centerY;
                const reach = getGlowWordReach(box.offsetWidth, box.offsetHeight, pose);
                const xReach = reach.halfWidth * WORD_SCALE_HEADROOM;
                const yReach = reach.halfHeight * WORD_SCALE_HEADROOM;
                left = Math.min(left, x - xReach);
                right = Math.max(right, x + xReach);
                top = Math.min(top, y - yReach);
                bottom = Math.max(bottom, y + yReach);
            }

            const pulse = Math.max(1, ...breathing?.scale ?? []);
            left = Math.min(left, left * pulse);
            right = Math.max(right, right * pulse);
            top = Math.min(top, top * pulse) + Math.min(0, ...breathing?.y ?? []);
            bottom = Math.max(bottom, bottom * pulse) + Math.max(0, ...breathing?.y ?? []);

            const width = viewport.clientWidth - VIEWPORT_INSET * 2;
            const height = viewport.clientHeight - VIEWPORT_INSET * 2;
            if (width <= 0 || height <= 0) return;
            const scale = Math.min(1, width / (right - left), height / (bottom - top));
            const limitX = VIEWPORT_INSET - area.offsetLeft - centerX;
            const limitY = VIEWPORT_INSET - area.offsetTop - centerY;
            const x = Math.min(Math.max(0, limitX - left * scale), limitX + width - right * scale);
            const y = Math.min(Math.max(0, limitY - top * scale), limitY + height - bottom * scale);
            setFit(scale === 1 && x === 0 && y === 0 ? '' : `translate(${x}px, ${y}px) scale(${scale})`);
        };

        measure();
        if (typeof ResizeObserver === 'undefined') return;
        // Fonts and reflow can resize words without changing the song or the WebView size.
        const observer = new ResizeObserver(measure);
        observer.observe(viewport);
        observer.observe(line);
        wordBoxes.forEach(box => observer.observe(box));
        return () => observer.disconnect();
    }, [lineKey, areaRef, words, viewportWidth, viewportHeight, breathing]);

    return fit
        ? (_: unknown, transform: string) => `${fit}${transform && transform !== 'none' ? ` ${transform}` : ''}`
        : undefined;
}
