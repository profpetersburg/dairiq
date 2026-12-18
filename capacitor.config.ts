import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ecodrops.dairiq',
  appName: 'DairiQ',
  webDir: 'public',
  // DairiQ is server-rendered Next.js. The native shell intentionally loads staging.
  server: {
    url: 'https://profpetersburg-dairi-f71x.bolt.host/',
    cleartext: false,
    allowNavigation: ['profpetersburg-dairi-f71x.bolt.host'],
  },
  android: {
    // Required by the community background-geolocation plugin for sustained callbacks.
    // Android dependency repositories are prioritised in the generated native project.
    useLegacyBridge: true,
  },
  plugins: {
    // Route fetch/XHR through native networking while the WebView is backgrounded.
    CapacitorHttp: {
      enabled: true,
    },
    BackgroundGeolocation: {
      backgroundMessage: 'DairiQ is sharing your location for delivery tracking.',
      backgroundTitle: 'DairiQ driver location active',
    },
  },
};

export default config;
