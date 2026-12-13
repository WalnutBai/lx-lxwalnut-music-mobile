const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')

/**
 * Metro configuration
 * https://facebook.github.io/metro/docs/configuration
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  resolver: {
    blockList: [
      /[\\/]\.tmp[\\/]/,
      /[\\/]\.workbuddy[\\/]/,
      /[\\/]graphify-out[\\/]/,
      /\.tmpdir$/,
      /[\\/]\.[^\\/]*\.tmpdir$/,
      /[\\/]\.[^\\/]*\.\d+\.[0-9a-f-]+\.tmpdir$/,
    ],
    extraNodeModules: {
      // crypto: require.resolve('react-native-quick-crypto'),
      // stream: require.resolve('stream-browserify'),
      buffer: require.resolve('@craftzdog/react-native-buffer'),
    },
  },
}

module.exports = mergeConfig(getDefaultConfig(__dirname), config)
