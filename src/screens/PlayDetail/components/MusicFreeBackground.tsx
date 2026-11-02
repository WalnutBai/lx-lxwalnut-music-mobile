import React, { useEffect, useMemo } from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import MaskedView from "@react-native-masked-view/masked-view";
import LinearGradient from "react-native-linear-gradient";


export const IMMERSIVE_CLEAR_VISIBLE_RATIO = 0.62;

export function getImmersiveCoverHeight(windowWidth: number) {
    return windowWidth;
}

interface IBackgroundProps {
    pic: string;
    immersiveCoverEnabled?: boolean;
    renderImmersiveCover?: boolean;
    showImmersiveCover?: boolean;
}

export default function MusicFreeBackground(props: IBackgroundProps) {
    const {
        pic,
        immersiveCoverEnabled = false,
        renderImmersiveCover,
        showImmersiveCover = false,
    } = props;
    const { width: windowWidth } = useWindowDimensions();

    const artworkSource = useMemo(() => {
        return {
            uri: pic,
        };
    }, [pic]);

    useEffect(() => {
        if (!immersiveCoverEnabled || !pic) {
            return;
        }
        Image.prefetch(pic);
    }, [immersiveCoverEnabled, pic]);

    if (!pic) {
        return null;
    }

    const immersiveCoverHeight = getImmersiveCoverHeight(windowWidth);
    const immersiveClearHeight =
        immersiveCoverHeight * IMMERSIVE_CLEAR_VISIBLE_RATIO;
    const immersiveFadeHeight = immersiveCoverHeight - immersiveClearHeight;
    const immersiveBlurSolidHeight = immersiveCoverHeight * 0.82;
    const immersiveBlurFadeHeight =
        immersiveCoverHeight - immersiveBlurSolidHeight;
    const shouldRenderImmersiveCover =
        immersiveCoverEnabled && (renderImmersiveCover ?? showImmersiveCover);

    return (
        <>
            <View style={style.background} />
            <Image
                fadeDuration={0}
                style={style.blur}
                blurRadius={50}
                resizeMode="cover"
                source={artworkSource}
            />
            {shouldRenderImmersiveCover ? (
                <Image
                    fadeDuration={0}
                    style={[style.blur, style.immersiveBaseBlur]}
                    blurRadius={50}
                    resizeMode="stretch"
                    source={artworkSource}
                />
            ) : null}
            {shouldRenderImmersiveCover ? (
                <View
                    key={pic}
                    pointerEvents="none"
                    renderToHardwareTextureAndroid
                    shouldRasterizeIOS
                    style={style.immersiveLayer}
                    collapsable={false}>
                    <MaskedView
                        style={[
                            style.immersiveArtworkMask,
                            {
                                width: immersiveCoverHeight,
                                height: immersiveCoverHeight,
                            },
                        ]}
                        androidRenderingMode="hardware"
                        collapsable={false}
                        renderToHardwareTextureAndroid
                        maskElement={
                            <View style={style.immersiveMask}>
                                <View
                                    style={[
                                        style.immersiveMaskSolid,
                                        { height: immersiveBlurSolidHeight },
                                    ]}
                                />
                                <LinearGradient
                                    colors={[
                                        "rgba(0,0,0,1)",
                                        "rgba(0,0,0,0)",
                                    ]}
                                    style={{ height: immersiveBlurFadeHeight }}
                                />
                            </View>
                        }>
                        <Image
                            fadeDuration={0}
                            blurRadius={34}
                            resizeMode="contain"
                            style={style.immersiveArtwork}
                            source={artworkSource}
                        />
                    </MaskedView>
                    <MaskedView
                        style={[
                            style.immersiveArtworkMask,
                            {
                                width: immersiveCoverHeight,
                                height: immersiveCoverHeight,
                            },
                        ]}
                        androidRenderingMode="hardware"
                        collapsable={false}
                        renderToHardwareTextureAndroid
                        maskElement={
                            <View style={style.immersiveMask}>
                                <View
                                    style={[
                                        style.immersiveMaskSolid,
                                        { height: immersiveClearHeight },
                                    ]}
                                />
                                <LinearGradient
                                    colors={[
                                        "rgba(0,0,0,1)",
                                        "rgba(0,0,0,0)",
                                    ]}
                                    style={{ height: immersiveFadeHeight }}
                                />
                            </View>
                        }>
                        <Image
                            fadeDuration={0}
                            style={[
                                style.immersiveArtwork,
                                {
                                    width: immersiveCoverHeight,
                                    height: immersiveCoverHeight,
                                },
                            ]}
                            resizeMode="contain"
                            source={artworkSource}
                        />
                    </MaskedView>
                </View>
            ) : null}
        </>
    );
}

const style = StyleSheet.create({
    background: {
        width: "100%",
        height: "100%",
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "#000",
    },
    blur: {
        width: "100%",
        height: "100%",
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        opacity: 0.5,
    },
    immersiveBaseBlur: {
        opacity: 0.5,
    },
    immersiveLayer: {
        ...StyleSheet.absoluteFillObject,
        alignItems: "center",
    },
    immersiveArtworkMask: {
        position: "absolute",
        top: 0,
    },
    immersiveMask: {
        width: "100%",
        height: "100%",
    },
    immersiveMaskSolid: {
        width: "100%",
        backgroundColor: "black",
    },
    immersiveArtwork: {
        width: "100%",
        height: "100%",
    },
});
