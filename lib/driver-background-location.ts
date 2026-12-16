import { Capacitor, registerPlugin } from '@capacitor/core';

type NativeLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  altitudeAccuracy: number | null;
  bearing: number | null;
  speed: number | null;
  time: number;
};

type NativeLocationError = {
  code?: string;
  message?: string;
};

type BackgroundGeolocationPlugin = {
  addWatcher(
    options: {
      backgroundMessage: string;
      backgroundTitle: string;
      requestPermissions: boolean;
      stale: boolean;
      distanceFilter: number;
    },
    callback: (location: NativeLocation | null, error?: NativeLocationError) => void
  ): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
};

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export function isNativeDriverRuntime(): boolean {
  return Capacitor.isNativePlatform();
}

function toBrowserPosition(location: NativeLocation): GeolocationPosition {
  const coords: GeolocationCoordinates = {
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy: location.accuracy,
    altitude: location.altitude,
    altitudeAccuracy: location.altitudeAccuracy,
    heading: location.bearing,
    speed: location.speed,
    toJSON: () => ({
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy,
      altitude: location.altitude,
      altitudeAccuracy: location.altitudeAccuracy,
      heading: location.bearing,
      speed: location.speed,
    }),
  };

  return {
    coords,
    timestamp: location.time,
    toJSON: () => ({ coords, timestamp: location.time }),
  };
}

/**
 * Starts the native location foreground service. Callers must already have
 * verified driver tracking consent and eligibility. The watcher is stopped
 * when the driver goes off duty, signs out, or has no active delivery.
 */
export async function watchNativeDriverLocation(
  onPosition: (position: GeolocationPosition) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Native background location is available only in the DairiQ mobile app.');
  }

  // Android 13+ requires notification permission for the persistent foreground
  // service notification. Ask only on Android and only when tracking is needed.
  if (Capacitor.getPlatform() === 'android') {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') {
      permission = await LocalNotifications.requestPermissions();
    }
    if (permission.display !== 'granted') {
      throw new Error('Allow notifications so Android can show the required location-tracking indicator.');
    }
  }

  const watcherId = await BackgroundGeolocation.addWatcher(
    {
      backgroundMessage: 'Your location is shared with DairiQ for nearby delivery matching and active delivery tracking.',
      backgroundTitle: 'DairiQ driver location active',
      requestPermissions: true,
      stale: false,
      distanceFilter: 25,
    },
    (location, error) => {
      if (error) {
        console.warn('[driver-background-gps] native watcher error', error);
        return;
      }
      if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return;
      onPosition(toBrowserPosition(location));
    }
  );

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    void BackgroundGeolocation.removeWatcher({ id: watcherId }).catch((error: unknown) => {
      console.error('[driver-background-gps] failed to stop native watcher', error);
    });
  };
}
