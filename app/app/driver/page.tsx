'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike, Loader2, AlertTriangle, MapPin, Package, Phone, Truck,
  Navigation, ShieldCheck, Camera, FileSignature, CheckCircle2, Clock,
  ChevronDown, ChevronUp, Upload, LocateFixed, Star, Power, Wallet, History, Bell, RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMyDriverProfile, fetchDriverQueue, fetchDeliverySettings,
  fetchDeliveryProof, fetchDriverKycDocuments, driverKycDocumentUrl, registerAsDriver, updateDriverProfile,
  driverRespondToAssignment, recordDeliveryLocation,
  submitDeliveryProof, uploadDeliveryProofFile, deliveryProofUrl,
  assignmentStatusTone, driverVerificationTone, vehicleLabelKey,
  DRIVER_VEHICLE_TYPES,
  type DeliveryDriver, type DriverQueueItem, type DeliverySettings,
  type DeliveryProof, type DriverVehicleType, type DeliveryProofType,
  type DriverAvailability, type DriverEarningsSummary,
  type DeliveryHistoryItem,
  fetchDriverEarningsSummary, fetchDriverDeliveryHistory,
  formatMoney, formatDate,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PushNotifications } from '@/components/driver/push-notifications';
import { DriverPayoutRequest } from '@/components/driver/payout-request';
import { DeliveryRouteMap } from '@/components/driver/delivery-route-map';
import { DriverHomeMap } from '@/components/driver/driver-home-map';
import { DriverDelayClaim } from '@/components/driver/delay-claim';
import { playNotificationSound } from '@/lib/notification-sound';

type InviteRow = {
  id: string;
  supplier_id: string;
  status: string;
  invited_at: string;
  supplier_name: string | null;
};

type DriverRequestPreferences = {
  request_radius_km: number;
  default_radius_km: number;
  min_radius_km: number;
  max_radius_km: number;
  driver_override_allowed: boolean;
  home_label: string | null;
  has_home_location: boolean;
  homeward_enabled: boolean;
  homeward_max_detour_km: number;
};

const EMPTY_REGISTRATION = {
  fullName: '',
  phone: '',
  email: '',
  vehicleType: 'MOTORBIKE' as DriverVehicleType,
  vehicleRegistration: '',
  vehicleCapacity: '',
  baseTown: '',
  baseCounty: '',
  idNumber: '',
  licenceNumber: '',
  acceptsTracking: false,
};

const PROOF_ICONS: Record<DeliveryProofType, typeof Camera> = {
  RECIPIENT_NAME: Package,
  SIGNATURE: FileSignature,
  PHOTO: Camera,
  OTP: ShieldCheck,
  GATE_NOTE: FileSignature,
};

export default function DriverPortalPage() {
  const { t, notificationSoundEnabled } = usePreferences();

  const [driver, setDriver] = useState<DeliveryDriver | null>(null);
  const [queue, setQueue] = useState<DriverQueueItem[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [proofs, setProofs] = useState<Map<string, DeliveryProof>>(new Map());
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [requestPreferences, setRequestPreferences] = useState<DriverRequestPreferences | null>(null);
  const [requestRadius, setRequestRadius] = useState('10');
  const [homeLabel, setHomeLabel] = useState('');
  const [requestPreferencesBusy, setRequestPreferencesBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [offerClock, setOfferClock] = useState(Date.now());
  const offerSoundActiveRef = useRef(true);

  const [form, setForm] = useState(EMPTY_REGISTRATION);
  const [kycFiles, setKycFiles] = useState<{
    idFront: File | null; idBack: File | null; licence: File | null;
    logbook: File | null; vehiclePhoto: File | null; selfie: File | null;
  }>({ idFront: null, idBack: null, licence: null, logbook: null, vehiclePhoto: null, selfie: null });
  const [driverMedia, setDriverMedia] = useState<{ selfieUrl: string | null; vehiclePhotoUrl: string | null }>({ selfieUrl: null, vehiclePhotoUrl: null });
  const [formError, setFormError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [proofDraft, setProofDraft] = useState<Record<string, ProofDraft>>({});
  const watchRef = useRef<number | null>(null);
  const presenceWatchRef = useRef<number | null>(null);
  const lastPresenceSentAtRef = useRef(0);
  const [presenceStatus, setPresenceStatus] = useState<'idle' | 'requesting' | 'active' | 'stale' | 'error' | 'ineligible'>('idle');
  const lastPresenceFixAtRef = useRef(0);
  const lastAssignmentFixAtRef = useRef(0);
  const [presenceMessage, setPresenceMessage] = useState('');
  const [presenceUpdatedAt, setPresenceUpdatedAt] = useState<string | null>(null);
  const [currentLocation, setCurrentLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [presenceRetry, setPresenceRetry] = useState(0);

  const [failItem, setFailItem] = useState<DriverQueueItem | null>(null);
  const [failReason, setFailReason] = useState('');
  const [failError, setFailError] = useState('');
  const [routeItem, setRouteItem] = useState<string | null>(null);

  const [earnings, setEarnings] = useState<DriverEarningsSummary | null>(null);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [history, setHistory] = useState<DeliveryHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const profile = await fetchMyDriverProfile();
      setDriver(profile);
      setSettings(await fetchDeliverySettings());

      if (profile) {
        try {
          const mediaDocs = await fetchDriverKycDocuments(profile.id);
          const selfieDocs = mediaDocs.filter((doc) => doc.document_type === 'driver-selfie');
          const vehicleDocs = mediaDocs.filter((doc) => doc.document_type === 'vehicle-photo');
          const selfieDoc = selfieDocs[selfieDocs.length - 1];
          const vehicleDoc = vehicleDocs[vehicleDocs.length - 1];
          const [selfieUrl, vehiclePhotoUrl] = await Promise.all([
            selfieDoc && /\.(jpe?g|png|webp)$/i.test(selfieDoc.storage_path) ? driverKycDocumentUrl(selfieDoc.storage_path) : Promise.resolve(null),
            vehicleDoc && /\.(jpe?g|png|webp)$/i.test(vehicleDoc.storage_path) ? driverKycDocumentUrl(vehicleDoc.storage_path) : Promise.resolve(null),
          ]);
          setDriverMedia({ selfieUrl, vehiclePhotoUrl });
        } catch {
          setDriverMedia({ selfieUrl: null, vehiclePhotoUrl: null });
        }
        const { data: preferenceData, error: preferenceError } = await supabase.rpc('get_my_driver_request_preferences');
        if (!preferenceError && preferenceData) {
          const preferences = preferenceData as DriverRequestPreferences;
          setRequestPreferences(preferences);
          setRequestRadius(String(preferences.request_radius_km));
          setHomeLabel(preferences.home_label ?? '');
        }
        const rows = await fetchDriverQueue();
        setQueue(rows);
        setRouteItem((current) => current ?? rows.find((item) =>
          ['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(item.assignment_status)
        )?.assignment_id ?? null);
        const proofRows = await fetchDeliveryProof(rows.map((r) => r.assignment_id));
        setProofs(new Map(proofRows.map((p) => [p.assignment_id, p])));

        const { data: inviteData } = await supabase
          .from('supplier_driver_relationships')
          .select('id, supplier_id, status, invited_at, suppliers(trading_name, legal_name)')
          .eq('driver_id', profile.id)
          .eq('status', 'INVITED');

        setInvites(
          (inviteData ?? []).map((row: Record<string, unknown>) => {
            const supplier = row.suppliers as { trading_name: string | null; legal_name: string } | null;
            return {
              id: String(row.id),
              supplier_id: String(row.supplier_id),
              status: String(row.status),
              invited_at: String(row.invited_at),
              supplier_name: supplier ? supplier.trading_name || supplier.legal_name : null,
            };
          })
        );
      } else {
        setQueue([]);
        setInvites([]);
      }
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const syncConnection = () => setIsOnline(navigator.onLine);
    syncConnection();
    window.addEventListener('online', syncConnection);
    window.addEventListener('offline', syncConnection);
    return () => {
      window.removeEventListener('online', syncConnection);
      window.removeEventListener('offline', syncConnection);
    };
  }, []);

  // A new delivery offer is a blocking, Uber-style decision prompt. Repeat the alert
  // while it is pending, and stop immediately when the driver responds or it expires.
  const incomingOffer = useMemo(() => queue.find((item) =>
    item.assignment_status === 'ASSIGNED' &&
    item.journey_stage === 'OFFERED' &&
    (!item.response_expires_at || new Date(item.response_expires_at).getTime() > offerClock)
  ) ?? null, [queue, offerClock]);

  useEffect(() => {
    const clock = window.setInterval(() => setOfferClock(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    if (!incomingOffer) {
      offerSoundActiveRef.current = false;
      return;
    }
    offerSoundActiveRef.current = true;
    const sound = () => {
      if (offerSoundActiveRef.current && notificationSoundEnabled) playNotificationSound('driver');
    };
    sound();
    const repeat = window.setInterval(sound, 3000);
    return () => {
      offerSoundActiveRef.current = false;
      window.clearInterval(repeat);
    };
  }, [incomingOffer?.assignment_id, notificationSoundEnabled]);

  // Keep driver requests fresh and process expired 90-second offers while the portal is open.
  useEffect(() => {
    if (!driver?.id) return;
    const interval = window.setInterval(async () => {
      try { setQueue(await fetchDriverQueue()); } catch { /* retain the last known queue until the next refresh */ }
    }, 15000);
    return () => window.clearInterval(interval);
  }, [driver?.id]);

  // Refresh the queue immediately when the app-wide realtime listener receives
  // a new assignment for this driver.
  useEffect(() => {
    const handleNewJob = () => { void load(); };
    window.addEventListener('dairiq:driver-job-request', handleNewJob);
    return () => window.removeEventListener('dairiq:driver-job-request', handleNewJob);
  }, [load]);

  // Capture consented GPS while the driver portal is foregrounded. The database
  // permits one live assignment per driver; keep the loop defensive in case old
  // data contains more than one underway job.
  useEffect(() => {
    if (watchRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }

    const activeAssignments = queue.filter(
      (item) =>
        ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(item.assignment_status) &&
        driver?.accepts_location_tracking
    );
    if (activeAssignments.length === 0 || !('geolocation' in navigator)) return;

    const publishAssignmentLocation = (position: GeolocationPosition) => {
      if (position.coords.accuracy != null && position.coords.accuracy > 100) return;
      setCurrentLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      lastAssignmentFixAtRef.current = position.timestamp || Date.now();
      setPresenceStatus('active');
      setPresenceUpdatedAt(new Date(position.timestamp || Date.now()).toLocaleTimeString());
      void Promise.all(activeAssignments.map((item) =>
        recordDeliveryLocation({
          assignmentId: item.assignment_id,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: position.coords.accuracy ?? null,
          speedKmh: position.coords.speed != null ? position.coords.speed * 3.6 : null,
          headingDeg: position.coords.heading ?? null,
        }).catch(() => undefined)
      ));
    };
    const requestAssignmentLocation = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.geolocation.getCurrentPosition(
        publishAssignmentLocation,
        () => { /* retain the last valid fix until GPS resumes */ },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
      );
    };
    watchRef.current = navigator.geolocation.watchPosition(
      publishAssignmentLocation,
      () => { /* permission refused; delivery completion remains available */ },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );
    // Mobile browsers commonly suspend GPS callbacks while locked. Reacquire immediately
    // when the app returns to the foreground instead of waiting for watchPosition.
    document.addEventListener('visibilitychange', requestAssignmentLocation);
    window.addEventListener('pageshow', requestAssignmentLocation);
    window.addEventListener('online', requestAssignmentLocation);
    lastAssignmentFixAtRef.current = 0;
    const assignmentFreshnessWatchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || lastAssignmentFixAtRef.current === 0) return;
      if (Date.now() - lastAssignmentFixAtRef.current > 90000) {
        setPresenceStatus('stale');
        setPresenceMessage('Your delivery GPS update is delayed. Keep DairiQ open and check location services; a fresh fix will be requested when the app resumes.');
      }
    }, 15000);
    requestAssignmentLocation();

    return () => {
      window.clearInterval(assignmentFreshnessWatchdog);
      document.removeEventListener('visibilitychange', requestAssignmentLocation);
      window.removeEventListener('pageshow', requestAssignmentLocation);
      window.removeEventListener('online', requestAssignmentLocation);
      if (watchRef.current !== null) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
    };
  }, [queue, driver?.accepts_location_tracking]);

  // Publish a fresh, consented GPS fix for idle-driver discovery. Request a one-off
  // position immediately (watchPosition alone can appear silent on some browsers),
  // then keep the position current while the driver portal remains foregrounded.
  useEffect(() => {
    if (presenceWatchRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(presenceWatchRef.current);
      presenceWatchRef.current = null;
    }
    lastPresenceSentAtRef.current = 0;
    lastPresenceFixAtRef.current = 0;
    setPresenceUpdatedAt(null);

    if (!driver || !driver.is_active || driver.verification_status !== 'VERIFIED' ||
        driver.availability !== 'AVAILABLE' || !driver.accepts_location_tracking) {
      setCurrentLocation(null);
      setPresenceStatus('ineligible');
      setPresenceMessage(!driver ? 'Driver profile unavailable.' :
        !driver.is_active ? 'Your driver profile is inactive.' :
        driver.verification_status !== 'VERIFIED' ? 'Your driver profile must be verified before appearing as a nearby driver.' :
        driver.availability !== 'AVAILABLE' ? 'Set your availability to Available to appear to nearby buyers.' :
        'Enable location tracking consent in your driver profile to appear to nearby buyers.');
      return;
    }
    if (!('geolocation' in navigator)) {
      setPresenceStatus('error');
      setPresenceMessage('This browser does not support location services.');
      return;
    }

    let disposed = false;
    setPresenceStatus('requesting');
    setPresenceMessage('Waiting for your device to provide a GPS location. Allow location access when prompted.');

    const publishPresence = async (position: GeolocationPosition) => {
      if (disposed) return;
      const accuracy = position.coords.accuracy;
      if (accuracy != null && accuracy > 100) {
        setPresenceStatus('requesting');
        setPresenceMessage(`GPS accuracy is currently ${Math.round(accuracy)}m. Waiting for a more accurate fix (100m or better).`);
        return;
      }
      setCurrentLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      lastPresenceFixAtRef.current = position.timestamp || Date.now();
      setPresenceStatus('active');
      setPresenceMessage('Your current location is being shared securely with nearby marketplace buyers while you are available.');
      setPresenceUpdatedAt(new Date(position.timestamp || Date.now()).toLocaleTimeString());
      // Avoid unnecessary database writes when the browser emits frequent GPS updates.
      const now = Date.now();
      if (now - lastPresenceSentAtRef.current < 10000) return;
      lastPresenceSentAtRef.current = now;
      const { data, error } = await supabase.rpc('record_driver_presence_location', {
        p_latitude: position.coords.latitude,
        p_longitude: position.coords.longitude,
        p_accuracy_m: accuracy ?? null,
      });
      if (disposed) return;
      if (error) {
        lastPresenceSentAtRef.current = 0;
        setPresenceStatus('error');
        setPresenceMessage(`Could not publish your GPS location: ${error.message}`);
        console.error('[driver-presence] RPC failed', error);
        return;
      }
      if (data !== true) {
        setPresenceStatus('ineligible');
        setPresenceMessage('The server did not accept this GPS fix. Check that you are verified, active, available and have location tracking consent enabled.');
        return;
      }
    };

    const onPositionError = (error: GeolocationPositionError) => {
      if (disposed) return;
      setCurrentLocation(null);
      setPresenceStatus('error');
      const reason = error.code === error.PERMISSION_DENIED
        ? 'Location permission is blocked. Allow location access for this site in your browser settings, then reload the driver portal.'
        : error.code === error.POSITION_UNAVAILABLE
          ? 'Your device could not determine its location. Check device location services and try again.'
          : 'The GPS request timed out. Keep the driver portal open and try again.';
      setPresenceMessage(reason);
    };

    const requestFreshPresence = () => {
      if (disposed || document.visibilityState !== 'visible') return;
      navigator.geolocation.getCurrentPosition(
        (position) => { void publishPresence(position); },
        onPositionError,
        { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
      );
    };
    requestFreshPresence();
    presenceWatchRef.current = navigator.geolocation.watchPosition(
      (position) => { void publishPresence(position); },
      onPositionError,
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 }
    );
    // Browsers can pause geolocation while a phone is locked. Reacquire and publish
    // a fresh fix on resume, tab visibility restoration, and network reconnection.
    document.addEventListener('visibilitychange', requestFreshPresence);
    window.addEventListener('pageshow', requestFreshPresence);
    window.addEventListener('online', requestFreshPresence);
    const freshnessWatchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || lastPresenceFixAtRef.current === 0) return;
      if (Date.now() - lastPresenceFixAtRef.current > 90000) {
        setPresenceStatus('stale');
        setPresenceMessage('Your GPS update is delayed. Keep DairiQ open and check that location services are enabled; a fresh fix will be requested automatically.');
      }
    }, 15000);

    return () => {
      disposed = true;
      window.clearInterval(freshnessWatchdog);
      document.removeEventListener('visibilitychange', requestFreshPresence);
      window.removeEventListener('pageshow', requestFreshPresence);
      window.removeEventListener('online', requestFreshPresence);
      if (presenceWatchRef.current !== null) {
        navigator.geolocation.clearWatch(presenceWatchRef.current);
        presenceWatchRef.current = null;
      }
    };
  }, [driver?.id, driver?.is_active, driver?.verification_status, driver?.availability, driver?.accepts_location_tracking, presenceRetry]);

  const register = async () => {
    setFormError('');
    const digits = form.phone.replace(/\D/g, '');
    const normalizedPhone = digits.startsWith('0') ? `254${digits.slice(1)}`
      : digits.startsWith('254') ? digits : `254${digits}`;
    const isMotorVehicle = form.vehicleType !== 'BICYCLE';
    const plate = form.vehicleRegistration.toUpperCase().replace(/\s+/g, ' ').trim();
    if (form.fullName.trim().length < 2) return setFormError('Enter the driver’s full legal name.');
    if (!/^254[17]\d{8}$/.test(normalizedPhone)) return setFormError('Enter a valid Kenyan mobile number, e.g. 0712 345 678 or +254 712 345 678.');
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setFormError('Enter a valid email address.');
    if (!/^\d{7,8}$/.test(form.idNumber.trim())) return setFormError('Enter a Kenyan National ID number (7–8 digits).');
    if (isMotorVehicle && !/^K[A-Z]{2}\s?\d{3}[A-Z]$/.test(plate)) return setFormError('Enter the vehicle registration in Kenyan format, e.g. KDA 123A.');
    if (isMotorVehicle && !/^[A-Z0-9/-]{5,20}$/i.test(form.licenceNumber.trim())) return setFormError('Enter a valid driving licence reference (5–20 letters or numbers).');
    if (!form.baseCounty || !form.baseTown) return setFormError('Select the driver’s base county and town.');
    const capacity = Number(form.vehicleCapacity);
    if (!form.vehicleCapacity || !Number.isFinite(capacity) || capacity <= 0) return setFormError('Enter vehicle carrying capacity in kilograms.');
    if (!kycFiles.idFront || !kycFiles.idBack || !kycFiles.vehiclePhoto || !kycFiles.selfie) return setFormError('Upload both sides of the National ID, a clear vehicle photo and a selfie of yourself.');
    const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (![kycFiles.vehiclePhoto, kycFiles.selfie].every((file) => file && imageTypes.includes(file.type))) return setFormError('The vehicle photo and driver selfie must be JPG, PNG or WebP images.');
    if (isMotorVehicle && (!kycFiles.licence || !kycFiles.logbook)) return setFormError('Upload the driving licence and vehicle logbook or proof of authorisation.');
    const allFiles = Object.values(kycFiles).filter((file): file is File => file instanceof File);
    if (allFiles.some(file => file.size > 10 * 1024 * 1024)) return setFormError('Each document must be 10 MB or smaller.');
    if (allFiles.some(file => !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type))) return setFormError('Documents must be JPG, PNG, WebP or PDF files.');
    setBusy('register');
    const uploadedDocuments: { document_type: string; storage_path: string }[] = [];
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please sign in again before submitting your application.');
      const uploadDocument = async (kind: string, file: File | null) => {
        if (!file) return;
        const mimeExtensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
        const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || mimeExtensions[file.type] || 'bin';
        const path = `${user.id}/${kind}-${crypto.randomUUID()}.${extension}`;
        const { error } = await supabase.storage.from('driver-kyc').upload(path, file, {
          contentType: file.type, upsert: false,
        });
        if (error) throw error;
        uploadedDocuments.push({ document_type: kind, storage_path: path });
      };
      await uploadDocument('national-id-front', kycFiles.idFront);
      await uploadDocument('national-id-back', kycFiles.idBack);
      await uploadDocument('driving-licence', kycFiles.licence);
      await uploadDocument('vehicle-logbook', kycFiles.logbook);
      await uploadDocument('vehicle-photo', kycFiles.vehiclePhoto);
      await uploadDocument('driver-selfie', kycFiles.selfie);
      const registeredDriver = await registerAsDriver({
        fullName: form.fullName.trim(),
        phone: `+${normalizedPhone}`,
        email: form.email.trim() || null,
        vehicleType: form.vehicleType,
        vehicleRegistration: isMotorVehicle ? plate : null,
        vehicleCapacityKg: capacity,
        baseTown: form.baseTown,
        baseCounty: form.baseCounty,
        idNumber: form.idNumber.trim(),
        licenceNumber: isMotorVehicle ? form.licenceNumber.trim().toUpperCase() : null,
        acceptsTracking: form.acceptsTracking,
      });
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) throw new Error('Your session expired. Please sign in again.');
      const { error: documentError } = await supabase.from('driver_kyc_documents').insert(
        uploadedDocuments.map((document) => ({
          driver_id: registeredDriver.id,
          uploaded_by: currentUser.id,
          document_type: document.document_type,
          storage_path: document.storage_path,
        }))
      );
      if (documentError) throw documentError;
      toast.success('Application submitted. Your documents are private and your driver profile is pending verification.');
      setKycFiles({ idFront: null, idBack: null, licence: null, logbook: null, vehiclePhoto: null, selfie: null });
      await load();
    } catch (error) {
      if (uploadedDocuments.length) await supabase.storage.from('driver-kyc').remove(uploadedDocuments.map((document) => document.storage_path));
      setFormError(error instanceof Error ? error.message : t('mp.drv.registerFailed'));
    }
    setBusy(null);
  };

  const answerInvite = async (invite: InviteRow, accept: boolean) => {
    setBusy(invite.id);
    try {
      const { error } = await supabase.rpc('respond_to_driver_invite', {
        p_relationship_id: invite.id,
        p_accept: accept,
        p_reason: null,
      });
      if (error) throw error;
      toast.success(accept ? t('mp.drv.inviteAccepted') : t('mp.drv.inviteDeclined'));
      await load();
    } catch {
      toast.error(t('mp.drv.inviteFailed'));
    }
    setBusy(null);
  };

  const act = async (
    item: DriverQueueItem,
    action: 'ACCEPT' | 'DECLINE' | 'START' | 'ARRIVE' | 'PICKUP' | 'COMPLETE' | 'FAIL',
    reason?: string
  ) => {
    if (!isOnline) {
      toast.error('No connection. Your action will be available when you are back online.');
      return;
    }
    setBusy(item.assignment_id);
    try {
      await driverRespondToAssignment(item.assignment_id, action, reason);
      toast.success(t('mp.drv.actionDone'));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('mp.drv.actionFailed'));
    }
    setBusy(null);
  };

  const toggleAvailability = async () => {
    if (!driver) return;
    if (!isOnline) { toast.error('No connection. Reconnect before changing your duty status.'); return; }
    const next: DriverAvailability = driver.availability === 'OFF_DUTY' ? 'AVAILABLE' : 'OFF_DUTY';
    setBusy('availability');
    try {
      const updated = await updateDriverProfile({ availability: next });
      setDriver(updated);
      toast.success(next === 'AVAILABLE' ? t('mp.drv.nowAvailable') : t('mp.drv.nowOffDuty'));
    } catch {
      toast.error(t('mp.drv.actionFailed'));
    }
    setBusy(null);
  };

  const openFailDialog = (item: DriverQueueItem) => {
    setFailItem(item);
    setFailReason('');
    setFailError('');
  };

  const confirmFail = async () => {
    if (!failItem) return;
    if (!failReason.trim()) {
      setFailError(t('mp.drv.reasonRequired'));
      return;
    }
    setBusy(failItem.assignment_id);
    try {
      await driverRespondToAssignment(failItem.assignment_id, 'FAIL', failReason.trim());
      toast.success(t('mp.drv.actionDone'));
      setFailItem(null);
      await load();
    } catch {
      toast.error(t('mp.drv.actionFailed'));
    }
    setBusy(null);
  };

  const toggleTracking = async (next: boolean) => {
    setBusy('tracking');
    try {
      const updated = await updateDriverProfile({ acceptsTracking: next });
      setDriver(updated);
      toast.success(t('mp.drv.trackingUpdated'));
    } catch {
      toast.error(t('mp.drv.actionFailed'));
    }
    setBusy(null);
  };

  const saveRequestRadius = async () => {
    const radius = Number(requestRadius);
    if (!requestPreferences || !Number.isFinite(radius) ||
        radius < requestPreferences.min_radius_km || radius > requestPreferences.max_radius_km) {
      toast.error(`Choose a range between ${requestPreferences?.min_radius_km ?? 1} and ${requestPreferences?.max_radius_km ?? 50} km.`);
      return;
    }
    setRequestPreferencesBusy(true);
    const { data, error } = await supabase.rpc('update_my_driver_request_preferences', {
      p_request_radius_km: radius,
      p_homeward_enabled: null,
    });
    setRequestPreferencesBusy(false);
    if (error) { toast.error(error.message || 'Could not update your request range.'); return; }
    setRequestPreferences(data as DriverRequestPreferences);
    toast.success('Your delivery request range has been updated.');
  };

  const saveHomeFromCurrentLocation = () => {
    if (!('geolocation' in navigator)) { toast.error('Location services are not available on this device.'); return; }
    setRequestPreferencesBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      const { data, error } = await supabase.rpc('update_my_driver_request_preferences', {
        p_home_latitude: position.coords.latitude,
        p_home_longitude: position.coords.longitude,
        p_home_label: homeLabel.trim() || 'Home',
        p_homeward_enabled: false,
      });
      setRequestPreferencesBusy(false);
      if (error) { toast.error(error.message || 'Could not save your home location.'); return; }
      setRequestPreferences(data as DriverRequestPreferences);
      toast.success('Home destination saved. You can now enable Homeward mode when you are away.');
    }, () => {
      setRequestPreferencesBusy(false);
      toast.error('Could not read your location. Enable location access and try again while at home.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  };

  const toggleHomewardMode = async (enabled: boolean) => {
    setRequestPreferencesBusy(true);
    const { data, error } = await supabase.rpc('update_my_driver_request_preferences', {
      p_homeward_enabled: enabled,
    });
    setRequestPreferencesBusy(false);
    if (error) { toast.error(error.message || 'Could not update Homeward mode.'); return; }
    setRequestPreferences(data as DriverRequestPreferences);
    toast.success(enabled ? 'Homeward mode is on. You will only be offered suitable jobs towards home.' : 'Homeward mode is off.');
  };

  const loadEarningsAndHistory = useCallback(async () => {
    setEarningsLoading(true);
    setHistoryLoading(true);
    try {
      const [summary, hist] = await Promise.all([
        fetchDriverEarningsSummary(),
        fetchDriverDeliveryHistory(50),
      ]);
      setEarnings(summary);
      setHistory(hist);
    } catch {
      // Non-fatal: the jobs tab still works
    }
    setEarningsLoading(false);
    setHistoryLoading(false);
  }, []);

  useEffect(() => {
    if (driver) loadEarningsAndHistory();
  }, [driver, loadEarningsAndHistory]);

  const draftFor = (assignmentId: string): ProofDraft =>
    proofDraft[assignmentId] ?? {
      proofType: 'RECIPIENT_NAME',
      recipientName: '',
      recipientRelationship: '',
      recipientPhone: '',
      notes: '',
      file: null,
    };

  const setDraft = (assignmentId: string, patch: Partial<ProofDraft>) =>
    setProofDraft((prev) => ({
      ...prev,
      [assignmentId]: { ...draftFor(assignmentId), ...patch },
    }));

  const saveProof = async (item: DriverQueueItem) => {
    if (!driver) return;
    const draft = draftFor(item.assignment_id);
    setBusy(`proof-${item.assignment_id}`);
    try {
      let signaturePath: string | undefined;
      let photoPath: string | undefined;

      if (draft.file && (draft.proofType === 'SIGNATURE' || draft.proofType === 'PHOTO')) {
        const path = await uploadDeliveryProofFile(
          driver.id,
          item.assignment_id,
          draft.file,
          draft.proofType === 'SIGNATURE' ? 'signature' : 'photo'
        );
        if (draft.proofType === 'SIGNATURE') signaturePath = path;
        else photoPath = path;
      }

      await submitDeliveryProof({
        assignmentId: item.assignment_id,
        proofType: draft.proofType,
        recipientName: draft.recipientName || undefined,
        recipientRelationship: draft.recipientRelationship || undefined,
        recipientPhone: draft.recipientPhone || undefined,
        signaturePath,
        photoPath,
        notes: draft.notes || undefined,
      });

      toast.success(t('mp.drv.proofSaved'));
      await load();
    } catch {
      toast.error(t('mp.drv.proofFailed'));
    }
    setBusy(null);
  };

  const viewProof = async (proof: DeliveryProof) => {
    const path = proof.photo_path ?? proof.signature_path;
    if (!path) return;
    const url = await deliveryProofUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const activeDelivery = useMemo(() => queue.find((item) =>
    ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(item.assignment_status) &&
    !['COMPLETED', 'FAILED', 'DECLINED'].includes(item.journey_stage)
  ) ?? null, [queue]);
  const activeDeliveryAction = activeDelivery?.journey_stage === 'TO_SUPPLIER' && activeDelivery.assignment_status === 'ACCEPTED'
    ? { action: 'START' as const, label: 'Start navigation to supplier' }
    : activeDelivery?.journey_stage === 'TO_SUPPLIER' && activeDelivery.assignment_status === 'IN_TRANSIT'
      ? { action: 'ARRIVE' as const, label: 'Arrived at supplier' }
      : activeDelivery?.journey_stage === 'AT_SUPPLIER' && activeDelivery.order_status === 'DISPATCHED'
        ? { action: 'PICKUP' as const, label: 'Confirm goods collected' }
        : activeDelivery?.journey_stage === 'TO_BUYER'
          ? { action: 'ARRIVE' as const, label: 'Arrived at buyer farm' }
          : activeDelivery?.journey_stage === 'AT_BUYER'
            ? { action: 'COMPLETE' as const, label: 'Complete delivery' }
            : null;
  const mapJob = useMemo(() => activeDelivery ?? queue.find((item) => item.assignment_status === 'ASSIGNED') ?? null, [queue, activeDelivery]);
  const mapIsCollectionLeg = Boolean(mapJob && ['OFFERED', 'TO_SUPPLIER', 'AT_SUPPLIER'].includes(mapJob.journey_stage));
  const mapDestinationLat = mapIsCollectionLeg ? mapJob?.supplier_lat : mapJob?.delivery_lat;
  const mapDestinationLng = mapIsCollectionLeg ? mapJob?.supplier_lng : mapJob?.delivery_lng;
  const mapDestination = mapDestinationLat != null && mapDestinationLng != null ? `${mapDestinationLat},${mapDestinationLng}` : mapIsCollectionLeg ? mapJob?.supplier_address || mapJob?.supplier_name || null : mapJob?.delivery_address || null;
  const mapDestinationLabel = mapIsCollectionLeg ? mapJob?.supplier_address || mapJob?.supplier_name || 'Collection point' : mapJob?.delivery_address || (mapJob ? 'Buyer delivery location' : null);
  const mapJourneyLabel = mapJob ? `${mapJob.order_number} · ${mapIsCollectionLeg ? 'Collection' : 'Buyer delivery'}` : driver?.availability === 'AVAILABLE' ? 'Available · waiting for a delivery request' : 'Off duty · map available when location sharing is enabled';

  const totals = useMemo(
    () => ({
      open: queue.filter((q) =>
        ['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(q.assignment_status)
      ).length,
      delivered: driver?.completed_deliveries ?? 0,
    }),
    [queue, driver]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!driver) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <Bike className="h-6 w-6 text-primary" />
            {t('mp.drv.registerTitle')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.drv.registerBody')}</p>
        </div>

        {formError && (
          <Card className="border-destructive/30 bg-destructive/5" role="alert">
            <CardContent className="flex items-center gap-3 p-4">
              <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
              <p className="flex-1 text-sm text-destructive">{formError}</p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="drv-name">{t('mp.drv.fullName')}</Label>
                <Input
                  id="drv-name"
                  name="name"
                  autoComplete="name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-phone">{t('mp.drv.phone')}</Label>
                <Input
                  id="drv-phone"
                  name="phone"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="0712 345 678 or +254 712 345 678"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="drv-email">{t('mp.drv.email')}</Label>
                <Input
                  id="drv-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t('mp.drv.emailHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-vehicle">{t('mp.drv.vehicleType')}</Label>
                <Select
                  value={form.vehicleType}
                  onValueChange={(v) => setForm({ ...form, vehicleType: v as DriverVehicleType })}
                >
                  <SelectTrigger id="drv-vehicle">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRIVER_VEHICLE_TYPES.map((v) => (
                      <SelectItem key={v} value={v}>{t(vehicleLabelKey(v))}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-cap">{t('mp.drv.vehicleCapacity')}</Label>
                <Input
                  id="drv-cap"
                  name="vehicle-capacity"
                  type="number"
                  min="0.1"
                  step="0.1"
                  autoComplete="off"
                  placeholder="e.g. 500"
                  value={form.vehicleCapacity}
                  onChange={(e) => setForm({ ...form, vehicleCapacity: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-county">{t('mp.drv.baseCounty')}</Label>
                <Select
                  value={form.baseCounty}
                  onValueChange={(v) => setForm({ ...form, baseCounty: v, baseTown: '' })}
                >
                  <SelectTrigger id="drv-county"><SelectValue placeholder="Select county" /></SelectTrigger>
                  <SelectContent>
                    {KENYA_COUNTIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-town">{t('mp.drv.baseTown')}</Label>
                <Select
                  value={form.baseTown}
                  onValueChange={(v) => setForm({ ...form, baseTown: v })}
                  disabled={!form.baseCounty}
                >
                  <SelectTrigger id="drv-town"><SelectValue placeholder={form.baseCounty ? 'Select town' : 'Select county first'} /></SelectTrigger>
                  <SelectContent>
                    {townsForCounty(form.baseCounty).map((tw) => (
                      <SelectItem key={tw} value={tw}>{tw}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drv-id">Kenyan National ID number</Label>
                <Input id="drv-id" name="id-number" inputMode="numeric" maxLength={8}
                  placeholder="7 or 8 digit ID number" value={form.idNumber}
                  onChange={(e) => setForm({ ...form, idNumber: e.target.value.replace(/\\D/g, '').slice(0, 8) })} />
              </div>
              {form.vehicleType !== 'BICYCLE' && (
                <div className="space-y-1.5">
                  <Label htmlFor="drv-licence">Driving licence number</Label>
                  <Input id="drv-licence" name="licence-number" autoComplete="off"
                    placeholder="Enter licence reference" value={form.licenceNumber}
                    onChange={(e) => setForm({ ...form, licenceNumber: e.target.value.toUpperCase() })} />
                </div>
              )}
              {form.vehicleType !== 'BICYCLE' && (
                <div className="space-y-1.5">
                  <Label htmlFor="drv-reg">Vehicle registration (Kenya)</Label>
                  <Input id="drv-reg" name="vehicle-registration" autoComplete="off"
                    placeholder="KDA 123A" value={form.vehicleRegistration.toUpperCase()}
                    onChange={(e) => setForm({ ...form, vehicleRegistration: e.target.value.toUpperCase() })} />
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-lg border p-4">
              <div>
                <h3 className="text-sm font-semibold">Identity and vehicle documents</h3>
                <p className="text-xs text-muted-foreground">Private uploads for administrator verification only. JPG, PNG, WebP or PDF; maximum 10 MB each.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {([
                  ['idFront', 'National ID – front', true, 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['idBack', 'National ID – back', true, 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['licence', 'Driving licence', form.vehicleType !== 'BICYCLE', 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['logbook', 'Vehicle logbook / proof of authorisation', form.vehicleType !== 'BICYCLE', 'image/jpeg,image/png,image/webp,application/pdf', undefined],
                  ['vehiclePhoto', 'Vehicle photo', true, 'image/jpeg,image/png,image/webp', 'environment'],
                  ['selfie', 'Driver selfie', true, 'image/jpeg,image/png,image/webp', 'user'],
                ] as const).filter(([, , required]) => required).map(([key, label, , accept, capture]) => (
                  <div className="space-y-1.5" key={key}>
                    <Label htmlFor={`drv-doc-${key}`}>{label} <span className="text-destructive">*</span></Label>
                    <Input id={`drv-doc-${key}`} type="file" accept={accept} capture={capture}
                      onChange={(e) => setKycFiles(prev => ({ ...prev, [key]: e.target.files?.[0] ?? null }))} />
                    {key === 'vehiclePhoto' && <p className="text-xs text-muted-foreground">Take a clear photo showing the whole vehicle. On mobile, the rear camera will open.</p>}
                    {key === 'selfie' && <p className="text-xs text-muted-foreground">Take a clear, front-facing photo of yourself. On mobile, the front camera will open.</p>}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
              <Switch
                checked={form.acceptsTracking}
                onCheckedChange={(v) => setForm({ ...form, acceptsTracking: v })}
                aria-label={t('mp.drv.shareLocation')}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t('mp.drv.shareLocation')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t('mp.drv.shareLocationHint')}
                </p>
              </div>
            </div>

            <Button onClick={register} disabled={busy === 'register'}>
              {busy === 'register' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.drv.register')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (driver.verification_status !== 'VERIFIED' || !driver.is_active) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <ShieldCheck className="h-6 w-6 text-primary" aria-hidden />
            Driver verification
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your delivery jobs, earnings and history become available after your driver profile is verified and active.
          </p>
        </div>
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-start gap-3 p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t(`mp.drv.verification.${driver.verification_status}`)}</p>
              {driver.verification_notes && (
                <p className="mt-1 text-sm text-muted-foreground">{driver.verification_notes}</p>
              )}
              {driver.verification_status === 'PENDING_VERIFICATION' && (
                <p className="mt-1 text-sm text-muted-foreground">Your application is awaiting review. You will be able to access the Driver Portal once approved.</p>
              )}
              {driver.verification_status === 'REJECTED' && (
                <p className="mt-1 text-sm text-muted-foreground">Please review the administrator notes and contact DairiQ support if you need to resubmit information.</p>
              )}
              {driver.verification_status === 'SUSPENDED' && (
                <p className="mt-1 text-sm text-muted-foreground">Contact DairiQ support to resolve the suspension before accepting deliveries.</p>
              )}
              {driver.verification_status === 'EXPIRED' && (
                <p className="mt-1 text-sm text-muted-foreground">Your verification needs renewal before you can accept deliveries.</p>
              )}
              {driver.verification_status === 'VERIFIED' && !driver.is_active && (
                <p className="mt-1 text-sm text-muted-foreground">Your driver profile is inactive. Contact DairiQ support to reactivate it.</p>
              )}
              <Link href="/app/driver/verification" className="mt-3 inline-flex">
                <Button variant="outline" size="sm">View verification details</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <section className="relative isolate overflow-hidden rounded-[1.75rem] bg-[#0f3d2e] px-5 py-5 text-white shadow-[0_18px_50px_rgba(15,61,46,0.16)] sm:px-7 sm:py-6">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[38px] border-white/[0.06]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 right-1/4 h-56 w-56 rounded-full bg-[#2f7d57]/35 blur-3xl" />
        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/85">
                <Bike className="h-3.5 w-3.5" aria-hidden /> DairiQ delivery partner
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('mp.drv.title')}</h1>
              <p className="mt-1 text-sm text-white/70">{driver.full_name} · {t(vehicleLabelKey(driver.vehicle_type))}{driver.vehicle_registration ? ` · ${driver.vehicle_registration}` : ''}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold', isOnline ? 'border-emerald-300/30 bg-emerald-400/10 text-emerald-100' : 'border-amber-200/30 bg-amber-300/10 text-amber-100')}>
                <span className={cn('h-2 w-2 rounded-full', isOnline ? 'bg-emerald-300' : 'bg-amber-300')} />
                {isOnline ? 'Connected' : 'No connection'}
              </span>
              <Badge variant="outline" className="border-white/20 bg-white/10 text-white">
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t(`mp.drv.verification.${driver.verification_status}`)}
              </Badge>
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className={cn('flex h-11 w-11 items-center justify-center rounded-full', driver.availability === 'AVAILABLE' ? 'bg-emerald-300/15 text-emerald-200' : 'bg-white/10 text-white/70')}>
                <Power className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold">{driver.availability === 'AVAILABLE' ? 'You’re on duty' : 'You’re off duty'}</p>
                <p className="text-xs text-white/65">{driver.availability === 'AVAILABLE' ? `Receiving requests within ${requestPreferences?.request_radius_km ?? requestPreferences?.default_radius_km ?? 10} km` : 'Go on duty when you are ready to receive delivery requests'}{requestPreferences?.homeward_enabled ? ' · Homeward mode on' : ''}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11 rounded-xl bg-white text-[#0f3d2e] hover:bg-white/90" disabled={busy === 'availability' || !isOnline} onClick={toggleAvailability}>
                {busy === 'availability' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {driver.availability === 'AVAILABLE' ? 'Go off duty' : 'Go on duty'}
              </Button>
              <Link href="/app/settings#driver-profile">
                <Button variant="outline" className="min-h-11 rounded-xl border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white">
                  <ShieldCheck className="mr-2 h-4 w-4" /> Profile
                </Button>
              </Link>
              <Button variant="outline" className="min-h-11 rounded-xl border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white" onClick={load}>
                <RefreshCw className="mr-2 h-4 w-4" /> Refresh
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
              <p className="text-xs text-white/65">Earnings</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{earnings ? formatMoney(earnings.total_earnings, earnings.currency) : '—'}</p>
              <p className="text-[11px] text-white/55">Total recorded</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
              <p className="text-xs text-white/65">Deliveries</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{totals.delivered}</p>
              <p className="text-[11px] text-white/55">Completed</p>
            </div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/[0.07] p-3 sm:col-span-1">
              <p className="text-xs text-white/65">Driver rating</p>
              <p className="mt-1 flex items-center gap-1.5 text-xl font-bold tabular-nums"><Star className="h-4 w-4 fill-[#f2b632] text-[#f2b632]" />{driver.rating_count > 0 ? driver.rating_avg?.toFixed(1) : 'New'}</p>
              <p className="text-[11px] text-white/55">{driver.rating_count} ratings</p>
            </div>
          </div>
        </div>
      </section>

      <DriverHomeMap
        latitude={currentLocation?.latitude ?? null}
        longitude={currentLocation?.longitude ?? null}
        destination={mapDestination}
        destinationLabel={mapDestinationLabel}
        journeyLabel={mapJourneyLabel}
        lastUpdatedAt={presenceUpdatedAt}
        locationStatus={presenceStatus === 'stale' ? 'stale' : currentLocation ? 'active' : presenceStatus}
        onRetry={() => setPresenceRetry((value) => value + 1)}
      />

      {activeDelivery && (
        <Card className="overflow-hidden rounded-[1.5rem] border-primary/20 shadow-sm">
          <CardHeader className="space-y-3 bg-primary/[0.04] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">On a delivery</p>
                <CardTitle className="mt-1 text-lg">{activeDelivery.order_number}</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">{activeDelivery.supplier_name}</p>
              </div>
              <Badge variant="outline" className="border-primary/25 bg-background text-primary">{activeDelivery.journey_stage.replace(/_/g, ' ')}</Badge>
            </div>
            <div className="grid grid-cols-4 gap-1.5" aria-label="Delivery progress">
              {[
                { label: 'Accepted', done: true },
                { label: 'To supplier', done: ['AT_SUPPLIER', 'TO_BUYER', 'AT_BUYER'].includes(activeDelivery.journey_stage) },
                { label: 'Collected', done: ['TO_BUYER', 'AT_BUYER'].includes(activeDelivery.journey_stage) },
                { label: 'To buyer', done: activeDelivery.journey_stage === 'AT_BUYER' },
              ].map((step) => (
                <div key={step.label} className="min-w-0">
                  <div className={cn('h-1.5 rounded-full', step.done ? 'bg-primary' : 'bg-muted')} />
                  <p className={cn('mt-1.5 truncate text-[10px] sm:text-xs', step.done ? 'font-semibold text-primary' : 'text-muted-foreground')}>{step.label}</p>
                </div>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex gap-3 rounded-xl border p-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Collect from</p><p className="mt-1 text-sm font-semibold">{activeDelivery.supplier_name}</p><p className="text-xs text-muted-foreground">{activeDelivery.supplier_address || 'Collection address not supplied'}</p></div>
              </div>
              <div className="flex gap-3 rounded-xl border p-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Deliver to</p><p className="mt-1 text-sm font-semibold">{activeDelivery.delivery_address || 'Buyer address'}</p>{activeDelivery.delivery_instructions && <p className="mt-1 text-xs text-muted-foreground">{activeDelivery.delivery_instructions}</p>}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <div><p className="text-xs text-muted-foreground">Expected driver earnings</p><p className="text-xl font-bold tabular-nums">{activeDelivery.fee_to_driver != null ? formatMoney(activeDelivery.fee_to_driver, activeDelivery.currency) : 'Pending'}</p><p className="mt-0.5 text-xs text-muted-foreground">{activeDelivery.billable_distance_km != null ? `${Number(activeDelivery.billable_distance_km).toFixed(1)} km billable distance` : 'Distance details unavailable'}</p></div>
              <div className="flex flex-wrap gap-2">
                {activeDelivery.recipient_phone && <a href={`tel:${activeDelivery.recipient_phone}`}><Button variant="outline" className="min-h-11"><Phone className="mr-2 h-4 w-4" />Call buyer</Button></a>}
                {activeDeliveryAction && <Button className="min-h-11" disabled={!isOnline || busy === activeDelivery.assignment_id} onClick={() => void act(activeDelivery, activeDeliveryAction.action)}>{busy === activeDelivery.assignment_id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{activeDeliveryAction.label}</Button>}
              </div>
            </div>
            {(activeDelivery.base_fee != null || activeDelivery.distance_fee != null || Number(activeDelivery.rural_return_km ?? 0) > 0) && (
              <details className="rounded-xl border px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold">Fee breakdown and order</summary>
                <div className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Order value</span><span className="font-medium tabular-nums">{formatMoney(activeDelivery.total_amount, activeDelivery.currency)}</span></div>
                  {activeDelivery.base_fee != null && <div className="flex justify-between gap-3"><span className="text-muted-foreground">Base fee</span><span className="tabular-nums">{formatMoney(activeDelivery.base_fee, activeDelivery.currency)}</span></div>}
                  {activeDelivery.distance_fee != null && <div className="flex justify-between gap-3"><span className="text-muted-foreground">Distance fee</span><span className="tabular-nums">{formatMoney(activeDelivery.distance_fee, activeDelivery.currency)}</span></div>}
                  {Number(activeDelivery.rural_return_km ?? 0) > 0 && <div className="flex justify-between gap-3"><span className="text-muted-foreground">Rural return allowance</span><span className="tabular-nums">{formatMoney(activeDelivery.fee_to_driver ?? 0, activeDelivery.currency)}</span></div>}
                </div>
              </details>
            )}
          </CardContent>
        </Card>
      )}

      <Card className={presenceStatus === 'active' ? 'border-primary/30 bg-primary/5' : presenceStatus === 'error' ? 'border-destructive/30 bg-destructive/5' : presenceStatus === 'stale' ? 'border-amber-500/40 bg-amber-50/60' : ''}>
        <CardContent className="flex items-start gap-3 p-4">
          <MapPin className={cn('mt-0.5 h-5 w-5 shrink-0', presenceStatus === 'active' ? 'text-primary' : presenceStatus === 'error' ? 'text-destructive' : presenceStatus === 'stale' ? 'text-amber-600' : 'text-muted-foreground')} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {presenceStatus === 'active' ? 'GPS location sharing is active' :
                presenceStatus === 'stale' ? 'GPS update delayed' :
                presenceStatus === 'requesting' ? 'Waiting for GPS location' :
                presenceStatus === 'error' ? 'GPS location unavailable' :
                presenceStatus === 'ineligible' ? 'Not currently discoverable by nearby buyers' : 'GPS location status'}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">{presenceMessage || 'Your location is only used to match you with nearby deliveries while you are available.'}</p>
            {presenceUpdatedAt && <p className="mt-1 text-xs text-muted-foreground">Last location update: {presenceUpdatedAt}</p>}
          </div>
          {(presenceStatus === 'error' || presenceStatus === 'stale') && <Button size="sm" variant="outline" onClick={() => setPresenceRetry((value) => value + 1)}>Retry GPS</Button>}
        </CardContent>
      </Card>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {driver.verification_status !== 'VERIFIED' && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-start gap-3 p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {t(`mp.drv.verification.${driver.verification_status}`)}
              </p>
              {driver.verification_notes && (
                <p className="mt-0.5 text-sm text-muted-foreground">{driver.verification_notes}</p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {invites.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t('mp.drv.invitesTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{invite.supplier_name ?? '—'}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('mp.orders.placedOn', { date: formatDate(invite.invited_at) })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === invite.id}
                    onClick={() => answerInvite(invite, false)}
                  >
                    {t('mp.drv.declineInvite')}
                  </Button>
                  <Button size="sm" disabled={busy === invite.id} onClick={() => answerInvite(invite, true)}>
                    {busy === invite.id && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                    {t('mp.drv.acceptInvite')}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="jobs" className="space-y-5">
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-2xl border border-border/70 bg-card p-1.5 shadow-sm">
          <TabsTrigger value="jobs" className="min-h-11 rounded-xl text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm sm:text-sm">
            <Truck className="mr-1.5 h-4 w-4" aria-hidden />
            {t('mp.drv.tabJobs')}
          </TabsTrigger>
          <TabsTrigger value="earnings" className="min-h-11 rounded-xl text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm sm:text-sm">
            <Wallet className="mr-1.5 h-4 w-4" aria-hidden />
            {t('mp.drv.tabEarnings')}
          </TabsTrigger>
          <TabsTrigger value="history" className="min-h-11 rounded-xl text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm sm:text-sm">
            <History className="mr-1.5 h-4 w-4" aria-hidden />
            {t('mp.drv.tabHistory')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="jobs" className="mt-0 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <Truck className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div>
                  <p className="text-xs text-muted-foreground">{t('mp.sd.liveJobs')}</p>
                  <p className="font-display text-xl font-bold tabular-nums">{totals.open}</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
                <div>
                  <p className="text-xs text-muted-foreground">{t('mp.sd.completedJobs')}</p>
                  <p className="font-display text-xl font-bold tabular-nums">{totals.delivered}</p>
                </div>
              </CardContent>
            </Card>
            {driver.rating_count > 0 && (
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <Star className="h-5 w-5 shrink-0 text-gold-500" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('mp.drv.rating')}</p>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {driver.rating_avg?.toFixed(1)}{' '}
                      <span className="text-sm font-normal text-muted-foreground">({driver.rating_count})</span>
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Delivery request range</CardTitle>
              <p className="text-sm text-muted-foreground">Choose how far from your current GPS location you are willing to travel to collect a delivery. Larger ranges can mean more requests and longer collection journeys.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="driver-request-range">Maximum collection range (km)</Label>
                  <Input id="driver-request-range" type="number" min={requestPreferences?.min_radius_km ?? 1}
                    max={requestPreferences?.max_radius_km ?? 50} step="1" value={requestRadius}
                    disabled={!requestPreferences?.driver_override_allowed || requestPreferencesBusy}
                    onChange={(event) => setRequestRadius(event.target.value)} />
                  <p className="text-xs text-muted-foreground">
                    {requestPreferences?.driver_override_allowed
                      ? `Allowed range: ${requestPreferences.min_radius_km}–${requestPreferences.max_radius_km} km. Platform default: ${requestPreferences.default_radius_km} km.`
                      : `DairiQ currently manages the request range centrally: ${requestPreferences?.default_radius_km ?? 10} km.`}
                  </p>
                </div>
                <Button onClick={() => void saveRequestRadius()} disabled={requestPreferencesBusy || !requestPreferences?.driver_override_allowed}>
                  {requestPreferencesBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save range
                </Button>
              </div>
              <div className="space-y-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.07] via-background to-background p-4 shadow-sm">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2"><p className="flex items-center gap-2 text-sm font-semibold"><Navigation className="h-4 w-4 text-primary" aria-hidden />Homeward destination</p><Badge variant={requestPreferences?.homeward_enabled ? "success" : "secondary"}>{requestPreferences?.homeward_enabled ? "Active" : "Optional"}</Badge></div>
                  <p className="text-xs text-muted-foreground">Set a preferred destination and keep earning on suitable deliveries that move you closer. DairiQ matches by route direction and the configured detour limit — not an exact drop-off match.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input value={homeLabel} onChange={(event) => setHomeLabel(event.target.value)} maxLength={120}
                    placeholder="Home label, e.g. Langas, Eldoret" aria-label="Home location label" />
                  <Button variant="outline" className="shrink-0 rounded-xl" onClick={saveHomeFromCurrentLocation} disabled={requestPreferencesBusy}>
                    <MapPin className="mr-2 h-4 w-4" />Save current location as Home
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-background/80 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{requestPreferences?.homeward_enabled ? 'Homeward mode is on' : 'Homeward mode is off'}</p>
                    <p className="text-xs text-muted-foreground">
                      {requestPreferences?.has_home_location
                        ? `Saved destination: ${requestPreferences.home_label || 'Home'}. Suitable requests are matched using an estimated detour of up to ${requestPreferences.homeward_max_detour_km} km.`
                        : 'Save your home location before enabling this mode.'}
                    </p>
                  </div>
                  <Switch checked={requestPreferences?.homeward_enabled ?? false}
                    disabled={requestPreferencesBusy || !requestPreferences?.has_home_location}
                    onCheckedChange={(enabled) => void toggleHomewardMode(enabled)}
                    aria-label="Enable Homeward mode" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-start gap-3">
                <LocateFixed className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {driver.accepts_location_tracking ? t('mp.drv.trackingOn') : t('mp.drv.trackingOff')}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t('mp.drv.trackingRetention', { days: settings?.location_retention_days ?? 30 })}\n                    {driver.accepts_location_tracking && driver.availability === 'AVAILABLE' ? ' Your current location is also shared with nearby marketplace suppliers while you are available; it is removed when you go off duty or withdraw consent.' : ''}
                  </p>
                </div>
              </div>
              <Switch
                checked={driver.accepts_location_tracking}
                disabled={busy === 'tracking'}
                onCheckedChange={toggleTracking}
                aria-label={t('mp.drv.shareLocation')}
              />
            </CardContent>
          </Card>

          <div>
            <h2 className="mb-3 font-display text-lg font-semibold">{t('mp.drv.queueTitle')}</h2>

            {queue.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                  <Package className="h-10 w-10 text-muted-foreground" />
                  <p className="font-medium">{t('mp.drv.queueEmpty')}</p>
                  <p className="max-w-md text-sm text-muted-foreground">{t('mp.drv.queueEmptyHint')}</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {queue.map((item) => {
                  const proof = proofs.get(item.assignment_id);
                  const next = item.journey_stage === 'OFFERED' ? { action: 'ACCEPT' as const, label: 'Accept delivery request' }
                    : item.journey_stage === 'TO_SUPPLIER' && item.assignment_status === 'ACCEPTED' ? { action: 'START' as const, label: 'Start navigation to supplier' }
                    : item.journey_stage === 'TO_SUPPLIER' && item.assignment_status === 'IN_TRANSIT' ? { action: 'ARRIVE' as const, label: 'Arrived at supplier' }
                    : item.journey_stage === 'AT_SUPPLIER' && item.order_status === 'DISPATCHED' ? { action: 'PICKUP' as const, label: 'Confirm goods collected' }
                    : item.journey_stage === 'TO_BUYER' ? { action: 'ARRIVE' as const, label: 'Arrived at buyer farm' }
                    : item.journey_stage === 'AT_BUYER' ? { action: 'COMPLETE' as const, label: 'Complete delivery' } : null;
                  const isOpen = expanded === item.assignment_id;
                  const draft = draftFor(item.assignment_id);
                  const canReport = ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(item.assignment_status);
                  const canReportDelay = ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(item.assignment_status);
                  const canProve = item.journey_stage === 'AT_BUYER';

                  return (
                    <Card key={item.assignment_id} className="overflow-hidden rounded-2xl border-border/70 shadow-sm transition-shadow hover:shadow-md">
                      <CardContent className="space-y-3 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-sm font-semibold">{item.order_number}</p>
                            <p className="text-xs text-muted-foreground">{item.supplier_name}</p>
                            {item.journey_stage === 'TO_SUPPLIER' && item.assignment_status === 'IN_TRANSIT' ? <p className="mt-1 text-xs font-semibold text-primary">Driver heading to collection point</p>
                              : item.journey_stage === 'TO_SUPPLIER' ? <p className="mt-1 text-xs font-semibold text-primary">Accepted — start navigation to collection point</p>
                              : item.journey_stage === 'AT_SUPPLIER' && item.order_status === 'DISPATCHED' ? <p className="mt-1 text-xs font-semibold text-primary">Goods marked ready — confirm collection</p>
                              : item.journey_stage === 'AT_SUPPLIER' ? <p className="mt-1 text-xs font-semibold text-warning">At collection point — waiting for supplier to mark the order ready</p>
                              : item.journey_stage === 'TO_BUYER' ? <p className="mt-1 text-xs font-semibold text-primary">Dispatched — heading to buyer’s farm</p>
                              : item.journey_stage === 'OFFERED' ? <p className="mt-1 text-xs font-semibold text-primary">Delivery request awaiting your response</p>
                              : item.journey_stage === 'AT_BUYER' ? <p className="mt-1 text-xs font-semibold text-primary">At buyer’s farm</p> : null}
                          </div>
                          <Badge
                            variant="outline"
                            className={cn('text-xs', assignmentStatusTone(item.assignment_status))}
                          >
                            {t(`mp.drv.status.${item.assignment_status}`)}
                          </Badge>
                        </div>

                        <div className="space-y-1.5 text-sm">
                          <p className="flex items-start gap-1.5 text-muted-foreground">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0"><strong className="font-medium text-foreground">Collection:</strong> {item.supplier_address || item.supplier_name}<br /><strong className="font-medium text-foreground">Drop-off:</strong> {item.delivery_address ?? '—'}</span>
                          </p>
                          {item.recipient_phone && (
                            <p className="flex items-center gap-1.5 text-muted-foreground">
                              <Phone className="h-3.5 w-3.5 shrink-0" />
                              <a className="hover:text-foreground" href={`tel:${item.recipient_phone}`}>
                                {item.recipient_phone}
                              </a>
                            </p>
                          )}
                          {item.estimated_arrival_at && (
                            <p className="flex items-center gap-1.5 text-muted-foreground">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              {t('mp.drv.eta')}: {formatDate(item.estimated_arrival_at)}
                            </p>
                          )}
                        </div>

                        {item.journey_stage === 'AT_SUPPLIER' && item.order_status !== 'DISPATCHED' && (
                          <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
                            You cannot confirm collection yet. The supplier must first accept the order, prepare the goods and mark it ready for driver collection. This delivery offer has already been accepted and will not expire while you are completing the journey.
                          </p>
                        )}

                        {item.delivery_instructions && (
                          <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                            {item.delivery_instructions}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm">
                          <div className="flex flex-wrap items-center gap-4">
                            <span>
                              <span className="text-muted-foreground">{t('mp.drv.orderValue')}: </span>
                              <span className="font-medium tabular-nums">
                                {formatMoney(item.total_amount, item.currency)}
                              </span>
                            </span>
                            {item.fee_to_driver != null && (
                              <span>
                                <span className="text-muted-foreground">{item.assignment_status === 'ASSIGNED' ? 'Expected driver earnings' : 'Driver earnings'}: </span>
                                <span className="font-medium tabular-nums">
                                  {formatMoney(item.fee_to_driver, item.currency)}
                                </span>
                              </span>
                            )}
                            {item.billable_distance_km != null && (
                              <span className="text-xs text-muted-foreground">
                                {Number(item.outbound_distance_km ?? 0).toFixed(1)} km outbound
                                {Number(item.rural_return_km ?? 0) > 0 ? ` + ${Number(item.rural_return_km).toFixed(1)} km rural return` : ''}
                              </span>
                            )}
                            {item.base_fee != null && item.distance_fee != null && (
                              <span className="text-xs text-muted-foreground">
                                Base {formatMoney(item.base_fee, item.currency)} + distance {formatMoney(item.distance_fee, item.currency)}
                              </span>
                            )}
                            {Number(item.traffic_delay_fee ?? 0) > 0 && (
                              <span className="text-xs text-muted-foreground">Traffic allowance {formatMoney(item.traffic_delay_fee ?? 0, item.currency)}</span>
                            )}
                            {Number(item.waiting_fee ?? 0) > 0 && (
                              <span className="text-xs text-muted-foreground">Waiting allowance {formatMoney(item.waiting_fee ?? 0, item.currency)}</span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {(item.delivery_lat != null && item.delivery_lng != null) || item.delivery_address ? (
                              <a
                                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(['TO_SUPPLIER','AT_SUPPLIER'].includes(item.journey_stage) ? (item.supplier_lat != null && item.supplier_lng != null ? `${item.supplier_lat},${item.supplier_lng}` : item.supplier_address ?? item.supplier_name) : (item.delivery_lat != null && item.delivery_lng != null ? `${item.delivery_lat},${item.delivery_lng}` : item.delivery_address ?? ''))}&travelmode=driving`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Button size="sm" variant="outline">
                                  <Navigation className="mr-1.5 h-3.5 w-3.5" />
                                  {t('mp.drv.openMaps')}
                                </Button>
                              </a>
                            ) : null}
                            {['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(item.assignment_status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setRouteItem(routeItem === item.assignment_id ? null : item.assignment_id)}
                              >
                                <MapPin className="mr-1.5 h-3.5 w-3.5" />
                                {t('mp.drv.routeMap')}
                              </Button>
                            )}
                            {canReport && (
                              <Button size="sm" variant="outline" disabled={busy === item.assignment_id} onClick={() => openFailDialog(item)}>
                                {t('mp.drv.failJob')}
                              </Button>
                            )}
                            {item.assignment_status === 'ASSIGNED' && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy === item.assignment_id}
                                onClick={() => act(item, 'DECLINE', 'Declined by driver')}
                              >
                                {t('mp.drv.declineJob')}
                              </Button>
                            )}
                            {next && (
                              <Button
                                size="sm"
                                disabled={busy === item.assignment_id}
                                onClick={() => act(item, next.action)}
                              >
                                {busy === item.assignment_id && (
                                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                )}
                                {next.label}
                              </Button>
                            )}
                          </div>
                        </div>

                        {canProve && (
                          <button
                            type="button"
                            className="flex w-full items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            onClick={() => setExpanded(isOpen ? null : item.assignment_id)}
                          >
                            <span className="flex items-center gap-1.5">
                              {proof ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                                  {t('mp.drv.proofRecorded')}
                                </>
                              ) : (
                                <>
                                  <Camera className="h-3.5 w-3.5" />
                                  {t('mp.drv.proofMissing')}
                                </>
                              )}
                            </span>
                            {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          </button>
                        )}

                    {routeItem === item.assignment_id && (
                      <DeliveryRouteMap
                        assignmentId={item.assignment_id}
                        destinationLat={['OFFERED','TO_SUPPLIER','AT_SUPPLIER'].includes(item.journey_stage) ? item.supplier_lat : item.delivery_lat}
                        destinationLng={['OFFERED','TO_SUPPLIER','AT_SUPPLIER'].includes(item.journey_stage) ? item.supplier_lng : item.delivery_lng}
                        destinationAddress={['OFFERED','TO_SUPPLIER','AT_SUPPLIER'].includes(item.journey_stage) ? (item.supplier_address || item.supplier_name) : item.delivery_address}
                      />
                    )}

                    {canReportDelay && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3">
                        <div>
                          <p className="text-sm font-medium">Unexpected delay?</p>
                          <p className="text-xs text-muted-foreground">Report traffic, road closures or waiting time for review.</p>
                        </div>
                        <DriverDelayClaim assignmentId={item.assignment_id} />
                      </div>
                    )}

                    {isOpen && (
                      <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                        <div>
                          <p className="text-sm font-semibold">{t('mp.drv.proofTitle')}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.drv.proofBody')}</p>
                        </div>

                        {proof && (
                          <div className="rounded-md border border-success/20 bg-success/5 p-2.5 text-xs">
                            <p className="font-medium text-success">{t('mp.drv.proofRecorded')}</p>
                            {proof.recipient_name && (
                              <p className="mt-0.5 text-muted-foreground">
                                {t('mp.sd.proofRecipient')}: {proof.recipient_name}
                              </p>
                            )}
                            {(proof.photo_path || proof.signature_path) && (
                              <button
                                type="button"
                                className="mt-1 font-medium text-primary hover:underline"
                                onClick={() => viewProof(proof)}
                              >
                                {t('mp.sd.viewProof')}
                              </button>
                            )}
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <Label htmlFor={`proof-type-${item.assignment_id}`}>
                            {t('mp.drv.proofType')}
                          </Label>
                          <Select
                            value={draft.proofType}
                            onValueChange={(v) =>
                              setDraft(item.assignment_id, { proofType: v as DeliveryProofType, file: null })
                            }
                          >
                            <SelectTrigger id={`proof-type-${item.assignment_id}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(Object.keys(PROOF_ICONS) as DeliveryProofType[]).map((type) => {
                                const Icon = PROOF_ICONS[type];
                                return (
                                  <SelectItem key={type} value={type}>
                                    <span className="flex items-center gap-2">
                                      <Icon className="h-3.5 w-3.5" />
                                      {t(`mp.drv.proof.${type}`)}
                                    </span>
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>

                        {draft.proofType !== 'GATE_NOTE' && (
                          <div className="space-y-1.5">
                            <Label htmlFor={`proof-name-${item.assignment_id}`}>
                              {t('mp.drv.recipientName')}
                            </Label>
                            <Input
                              id={`proof-name-${item.assignment_id}`}
                              value={draft.recipientName}
                              onChange={(e) =>
                                setDraft(item.assignment_id, { recipientName: e.target.value })
                              }
                            />
                          </div>
                        )}

                        {draft.proofType === 'RECIPIENT_NAME' && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label htmlFor={`proof-rel-${item.assignment_id}`}>
                                {t('mp.drv.recipientRelationship')}
                              </Label>
                              <Input
                                id={`proof-rel-${item.assignment_id}`}
                                placeholder={t('mp.drv.recipientRelationshipPlaceholder')}
                                value={draft.recipientRelationship}
                                onChange={(e) =>
                                  setDraft(item.assignment_id, { recipientRelationship: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label htmlFor={`proof-phone-${item.assignment_id}`}>
                                {t('mp.drv.recipientPhone')}
                              </Label>
                              <Input
                                id={`proof-phone-${item.assignment_id}`}
                                inputMode="tel"
                                value={draft.recipientPhone}
                                onChange={(e) =>
                                  setDraft(item.assignment_id, { recipientPhone: e.target.value })
                                }
                              />
                            </div>
                          </div>
                        )}

                        {(draft.proofType === 'SIGNATURE' || draft.proofType === 'PHOTO') && (
                          <div className="space-y-1.5">
                            <Label htmlFor={`proof-file-${item.assignment_id}`}>
                              {t('mp.drv.attachFile')}
                            </Label>
                            <Input
                              id={`proof-file-${item.assignment_id}`}
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
                              onChange={(e) =>
                                setDraft(item.assignment_id, { file: e.target.files?.[0] ?? null })
                              }
                            />
                            <p className="text-xs text-muted-foreground">{t('mp.drv.attachHint')}</p>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <Label htmlFor={`proof-notes-${item.assignment_id}`}>
                            {t('mp.drv.proofNotes')}
                          </Label>
                          <Textarea
                            id={`proof-notes-${item.assignment_id}`}
                            rows={2}
                            placeholder={t('mp.drv.proofNotesPlaceholder')}
                            value={draft.notes}
                            onChange={(e) => setDraft(item.assignment_id, { notes: e.target.value })}
                          />
                        </div>

                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            size="sm"
                            disabled={busy === `proof-${item.assignment_id}`}
                            onClick={() => saveProof(item)}
                          >
                            {busy === `proof-${item.assignment_id}` ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {t('mp.drv.proofTitle')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
        </div>
        </TabsContent>

        <TabsContent value="earnings" className="mt-0 space-y-5">
          {earningsLoading ? (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-14 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                <span className="text-sm">{t('mp.drv.earningsLoading')}</span>
              </CardContent>
            </Card>
          ) : earnings ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <Wallet className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">Gross earnings</p>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {formatMoney(earnings.gross_earnings, earnings.currency)}
                    </p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <Wallet className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">DairiQ commission</p>
                    <p className="font-display text-xl font-bold tabular-nums">
                      −{formatMoney(earnings.commission_total, earnings.currency)}
                    </p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <Wallet className="h-5 w-5 shrink-0 text-success" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('mp.drv.totalEarnings')} (net)</p>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {formatMoney(earnings.total_earnings, earnings.currency)}
                    </p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('mp.drv.completedCount')}</p>
                    <p className="font-display text-xl font-bold tabular-nums">{earnings.completed_count}</p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <Star className="h-5 w-5 shrink-0 text-gold-500" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('mp.drv.avgRating')}</p>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {earnings.rating_count > 0
                        ? (earnings.avg_rating ?? 0).toFixed(1)
                        : '—'}
                      {earnings.rating_count > 0 && (
                        <span className="ml-1 text-sm font-normal text-muted-foreground">
                          ({earnings.rating_count})
                        </span>
                      )}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card>
              <CardContent className="py-14 text-center text-sm text-muted-foreground">
                {t('mp.drv.earningsError')}
              </CardContent>
            </Card>
          )}

          <PushNotifications />

          <DriverPayoutRequest />
        </TabsContent>

        <TabsContent value="history" className="mt-0 space-y-5">
          {historyLoading ? (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-14 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                <span className="text-sm">{t('mp.drv.historyLoading')}</span>
              </CardContent>
            </Card>
          ) : history.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                <History className="h-10 w-10 text-muted-foreground" aria-hidden />
                <p className="font-medium">{t('mp.drv.historyEmpty')}</p>
                <p className="max-w-md text-sm text-muted-foreground">{t('mp.drv.historyEmptyHint')}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {history.map((item) => (
                <Card key={item.assignment_id}>
                  <CardContent className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold">{item.order_number}</p>
                        <p className="text-xs text-muted-foreground">{item.supplier_name}</p>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn('text-xs', assignmentStatusTone(item.assignment_status))}
                      >
                        {t(`mp.drv.status.${item.assignment_status}`)}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-sm">
                      <div className="flex flex-wrap items-center gap-4">
                        {item.fee_to_driver != null && (
                          <>
                            <span>
                              <span className="text-muted-foreground">Gross: </span>
                              <span className="font-medium tabular-nums">
                                {formatMoney(item.fee_to_driver, item.currency)}
                              </span>
                            </span>
                            {item.driver_commission_amount > 0 && (
                              <span>
                                <span className="text-muted-foreground">Commission ({Number(item.driver_commission_pct).toFixed(1)}%): </span>
                                <span className="font-medium tabular-nums">
                                  −{formatMoney(item.driver_commission_amount, item.currency)}
                                </span>
                              </span>
                            )}
                            <span>
                              <span className="text-muted-foreground">Net to you: </span>
                              <span className="font-semibold tabular-nums">
                                {formatMoney(item.net_earnings, item.currency)}
                              </span>
                            </span>
                          </>
                        )}
                        {item.completed_at && (
                          <span className="text-muted-foreground">
                            {formatDate(item.completed_at)}
                          </span>
                        )}
                      </div>
                      {item.has_proof ? (
                        <span className="flex items-center gap-1.5 text-xs text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                          {t('mp.drv.proofRecorded')}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Camera className="h-3.5 w-3.5" aria-hidden />
                          {t('mp.drv.proofMissing')}
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(incomingOffer)}
        onOpenChange={() => { /* The driver must explicitly accept or decline this offer. */ }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] max-w-md overflow-y-auto border-2 border-primary shadow-2xl"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          {incomingOffer && (
            <>
              <DialogHeader>
                <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
                  <Truck className="h-7 w-7 text-primary" aria-hidden />
                </div>
                <DialogTitle className="text-center text-2xl">New delivery request</DialogTitle>
                <DialogDescription className="text-center">
                  Accept this delivery before the countdown expires.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-xl bg-primary/5 p-4 text-center">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Expected earnings</p>
                <p className="mt-1 text-3xl font-bold tabular-nums">
                  {incomingOffer.fee_to_driver != null
                    ? formatMoney(incomingOffer.fee_to_driver, incomingOffer.currency)
                    : 'To be confirmed'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {incomingOffer.billable_distance_km != null
                    ? `${Number(incomingOffer.billable_distance_km).toFixed(1)} km delivery distance`
                    : 'Delivery distance shown in the route details'}
                </p>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div>
                    <p className="font-semibold">Collect from</p>
                    <p>{incomingOffer.supplier_name}</p>
                    {incomingOffer.supplier_address && <p className="text-muted-foreground">{incomingOffer.supplier_address}</p>}
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div>
                    <p className="font-semibold">Deliver to</p>
                    <p>{incomingOffer.delivery_address || 'Buyer location provided in route details'}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <span className="text-muted-foreground">Vehicle</span>
                  <span className="font-medium">{incomingOffer.vehicle_type?.replaceAll('_', ' ') || driver?.vehicle_type?.replaceAll('_', ' ') || 'Your registered vehicle'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Order</span>
                  <span className="font-mono font-medium">{incomingOffer.order_number}</span>
                </div>
              </div>
              {incomingOffer.response_expires_at && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-center text-sm text-amber-900">
                  Request expires in <strong className="tabular-nums">
                    {Math.max(0, Math.ceil((new Date(incomingOffer.response_expires_at).getTime() - offerClock) / 1000))} seconds
                  </strong>
                </div>
              )}
              <DialogFooter className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full border-destructive text-destructive hover:bg-destructive/10"
                  disabled={!isOnline || busy === incomingOffer.assignment_id}
                  onClick={() => {
                    offerSoundActiveRef.current = false;
                    void act(incomingOffer, 'DECLINE', 'Declined by driver');
                  }}
                >
                  Decline
                </Button>
                <Button
                  type="button"
                  className="h-12 w-full"
                  disabled={busy === incomingOffer.assignment_id}
                  onClick={() => {
                    offerSoundActiveRef.current = false;
                    void act(incomingOffer, 'ACCEPT');
                  }}
                >
                  {busy === incomingOffer.assignment_id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                  Accept delivery
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(failItem)} onOpenChange={(open) => !open && setFailItem(null)}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('mp.drv.failJob')}</DialogTitle>
            <DialogDescription>{t('mp.drv.failPrompt')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="fail-reason">{t('mp.drv.reason')}</Label>
            <Textarea
              id="fail-reason"
              rows={3}
              value={failReason}
              onChange={(e) => setFailReason(e.target.value)}
              aria-invalid={Boolean(failError)}
            />
            {failError && (
              <p className="text-sm text-destructive" role="alert">{failError}</p>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setFailItem(null)}>
              {t('mp.drv.cancelFail')}
            </Button>
            <Button variant="destructive" disabled={busy === failItem?.assignment_id} onClick={confirmFail}>
              {busy === failItem?.assignment_id && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
              {t('mp.drv.confirmFail')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type ProofDraft = {
  proofType: DeliveryProofType;
  recipientName: string;
  recipientRelationship: string;
  recipientPhone: string;
  notes: string;
  file: File | null;
};
