// Slims the Android build for real phones.
//
// Expo's template builds native code for four CPU types and stores it
// uncompressed. That made the preview APK 215 MB, of which 96 MB was x86 /
// x86_64 code only emulators use. Phones downloading a file that size often
// end up with a truncated copy, which Android rejects as "There was a problem
// parsing the package".
//
//   * preview + production: ARM only (every real Android phone is ARM).
//   * preview: native libraries compressed too. Preview APKs are sideloaded,
//     so download size matters more than the extra install-time unpacking.
//     Production ships as an app bundle, where Play does its own compression.
//   * development: untouched, so dev builds still run on an x86 emulator.
//
// EAS_BUILD_PROFILE is set by EAS Build while it prebuilds the project.
const { withGradleProperties } = require('expo/config-plugins');

function setProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing) existing.value = value;
  else properties.push({ type: 'property', key, value });
}

module.exports = function withPhoneOnlyAndroid(config) {
  return withGradleProperties(config, (mod) => {
    const profile = process.env.EAS_BUILD_PROFILE;
    if (!profile || profile === 'development') return mod;

    setProperty(mod.modResults, 'reactNativeArchitectures', 'armeabi-v7a,arm64-v8a');
    if (profile === 'preview') setProperty(mod.modResults, 'expo.useLegacyPackaging', 'true');
    return mod;
  });
};
