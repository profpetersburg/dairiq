const config = {
  appId: 'com.ecodrops.dairiq',
  appName: 'DairiQ',
  webDir: 'public',
  server: {
    // Native builds load staging only. Production requires a separate approved release.
    url: 'https://profpetersburg-dairi-f71x.bolt.host/',
    cleartext: false,
    allowNavigation: ['profpetersburg-dairi-f71x.bolt.host'],
  },
  plugins: {
    BackgroundGeolocation: {
      backgroundMessage: 'DairiQ is sharing your location for delivery tracking.',
      requestPermissions: true,
    },
  },
};

export default config;
