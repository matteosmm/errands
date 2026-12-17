module.exports = function (api) {
  api.cache(true);
  return {
    // babel-preset-expo (SDK 54) adds `react-native-worklets/plugin` itself
    // whenever react-native-worklets is installed. Listing it here as well ran
    // the worklet transform twice — do not add it back.
    presets: [['babel-preset-expo', { jsxImportSource: 'react' }]],
  };
};
