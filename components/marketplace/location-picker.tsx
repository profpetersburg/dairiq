'use client';

import { useEffect, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';

type Coordinates = { lat: number; lng: number };
type PlaceSuggestion = { placeId: string; text: string; mainText?: string; secondaryText?: string };
type SelectedPlace = { address: string; lat: number; lng: number };

type Props = {
  label: string;
  value: string;
  coordinates: Coordinates | null;
  onTextChange: (value: string) => void;
  onSelect: (place: SelectedPlace) => void;
  onCapture: (coordinates: Coordinates) => void;
  helperText?: string;
};

export function LocationPicker({ label, value, coordinates, onTextChange, onSelect, onCapture, helperText }: Props) {
  const [query, setQuery] = useState(value);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setQuery(value), [value]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 3 || term === value && coordinates) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setError('');
      const { data, error: invokeError } = await supabase.functions.invoke('marketplace-location-search', {
        body: { action: 'autocomplete', input: term },
      });
      if (cancelled) return;
      setSearching(false);
      if (invokeError) {
        setSuggestions([]);
        setError(invokeError.message || 'Location search is temporarily unavailable.');
        return;
      }
      setSuggestions((data?.suggestions ?? []) as PlaceSuggestion[]);
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, value, coordinates]);

  const choosePlace = async (placeId: string) => {
    setSelecting(true);
    setError('');
    const { data, error: invokeError } = await supabase.functions.invoke('marketplace-location-search', {
      body: { action: 'details', placeId },
    });
    setSelecting(false);
    if (invokeError || !data?.location || !data?.address) {
      setError(invokeError?.message || 'We could not resolve that location. Please choose another result.');
      return;
    }
    const selected = {
      address: String(data.address),
      lat: Number(data.location.latitude),
      lng: Number(data.location.longitude),
    };
    if (!Number.isFinite(selected.lat) || !Number.isFinite(selected.lng)) {
      setError('The selected place did not return valid map coordinates.');
      return;
    }
    setQuery(selected.address);
    setSuggestions([]);
    onSelect(selected);
  };

  const capture = () => {
    if (!navigator.geolocation) {
      setError('This device does not support location capture.');
      return;
    }
    setCapturing(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCapturing(false);
        onCapture({ lat: position.coords.latitude, lng: position.coords.longitude });
      },
      () => {
        setCapturing(false);
        setError('Could not access your location. Allow location permission or search for a place instead.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>{label}</Label>
        <Button type="button" size="sm" variant="outline" onClick={capture} disabled={capturing}>
          {capturing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <MapPin className="mr-1.5 h-3.5 w-3.5" />}
          Use current location
        </Button>
      </div>
      <div className="relative">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => {
              const next = event.target.value;
              setQuery(next);
              setSuggestions([]);
              onTextChange(next);
            }}
            placeholder="Search address, town, village, landmark or business"
            className="pl-9 pr-9"
            autoComplete="off"
            aria-label={label}
          />
          {query && (
            <button type="button" onClick={() => { setQuery(''); setSuggestions([]); onTextChange(''); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Clear location search">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {(searching || selecting) && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />{selecting ? 'Loading selected place…' : 'Searching locations…'}</p>}
        {suggestions.length > 0 && (
          <div className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-popover shadow-lg" role="listbox">
            {suggestions.map((suggestion) => (
              <button key={suggestion.placeId} type="button" role="option" aria-selected="false" disabled={selecting} onClick={() => choosePlace(suggestion.placeId)} className="flex w-full items-start gap-3 border-b border-border/60 px-3 py-3 text-left last:border-0 hover:bg-muted disabled:opacity-50">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{suggestion.mainText || suggestion.text}</span>
                  {suggestion.secondaryText && <span className="block text-xs text-muted-foreground">{suggestion.secondaryText}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      {helperText && <p className="text-xs text-muted-foreground">{helperText}</p>}
      {coordinates ? (
        <p className="rounded-md border border-success/20 bg-success/5 px-3 py-2 text-xs text-success">
          Map location set · {coordinates.lat.toFixed(5)}, {coordinates.lng.toFixed(5)}
        </p>
      ) : (
        <p className="text-xs text-amber-700">Choose a search result or use current location to set the map coordinates.</p>
      )}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
