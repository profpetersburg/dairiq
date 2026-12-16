import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ecodrops.dairiq',
  appName: 'DairiQ',
  webDir: 'public',
  server: {
    // Native builds load the staging web application. Do not point this at production
    // until a separately approved production mobile release is prepared.
    url: 'https://profpetersburg-dairi-f71x.bolt.host/',
    cleartext: false,
    allowNavigation: ['profpetersburg-dairi-f71x.bolt.host'],
  },
  plugins: {
    BackgroundGeolocation: {
      // The native tracking service must only be started after explicit driver consent
      // and while the driver is on duty or has an active delivery.
      backgroundMessage: 'DairiQ is sharing your location for delivery tracking.',
      requestPermissions: true,
    },
  },
};

export default config;
