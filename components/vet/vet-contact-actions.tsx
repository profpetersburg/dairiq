'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, MessageCircle, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchContactableVets, findOrCreateConversation, whatsappVetLink,
  type VetContact,
} from '@/lib/vet-chat';

/**
 * Farmer-side contact entry point for a veterinarian.
 * Renders "Message" (in-app chat) and "WhatsApp" (click-to-chat deep link).
 * Optionally scoped to an animal so the conversation is contextualised.
 */
export function VetContactActions({
  farmId,
  vetUserId,
  vetName,
  vetPhone,
  farmName,
  animalId,
  animalTag,
  size = 'sm',
}: {
  farmId: string;
  vetUserId: string;
  vetName: string;
  vetPhone: string | null;
  farmName?: string;
  animalId?: string | null;
  animalTag?: string | null;
  size?: 'sm' | 'default';
}) {
  const { t } = usePreferences();
  const [opening, setOpening] = useState(false);
  const [resolvedFarmName, setResolvedFarmName] = useState(farmName ?? '');

  useEffect(() => {
    if (farmName || resolvedFarmName) return;
    let alive = true;
    supabase.from('farms').select('name').eq('id', farmId).maybeSingle()
      .then(({ data }: { data: { name: string } | null }) => { if (alive && data?.name) setResolvedFarmName(data.name); });
    return () => { alive = false; };
  }, [farmName, farmId, resolvedFarmName]);

  const openChat = async () => {
    setOpening(true);
    try {
      const conversation = await findOrCreateConversation({
        farmId,
        vetUserId,
        animalId: animalId ?? null,
        subject: animalTag ? `Animal ${animalTag}` : undefined,
      });
      sessionStorage.setItem('dairiq:pending-vet-chat', conversation.id);
      window.dispatchEvent(new CustomEvent('dairiq:open-vet-chat', { detail: conversation.id }));
    } catch {
      toast.error(t('vet.chat.contactFailed'));
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="flex gap-1.5">
      <Button size={size} variant="outline" onClick={openChat} disabled={opening}>
        {opening ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-1.5 h-4 w-4" />}
        {t('vet.chat.startChat')}
      </Button>
      {vetPhone ? (
        <Button asChild size={size} variant="outline">
          <a
            href={whatsappVetLink(vetPhone, resolvedFarmName || 'my farm', vetName, animalTag ?? undefined)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Phone className="mr-1.5 h-4 w-4" />
            {t('vet.chat.whatsapp')}
          </a>
        </Button>
      ) : (
        <Button
          size={size}
          variant="outline"
          disabled
          title={t('vet.chat.whatsappNoNumber')}
        >
          <Phone className="mr-1.5 h-4 w-4" />
          {t('vet.chat.whatsapp')}
        </Button>
      )}
    </div>
  );
}

/**
 * Conversation launcher used from the Health > Veterinary care tab and from an
 * animal context: pick one of the farm's authorised vets and start a chat.
 */
export function VetContactLauncher({
  farmId,
  farmName,
  animalId,
  animalTag,
  onStarted,
}: {
  farmId: string;
  farmName?: string;
  animalId?: string | null;
  animalTag?: string | null;
  onStarted?: () => void;
}) {
  const { t } = usePreferences();
  const [vets, setVets] = useState<VetContact[] | null>(null);
  const [vetUserId, setVetUserId] = useState('');
  const [opening, setOpening] = useState(false);
  const [resolvedFarmName, setResolvedFarmName] = useState(farmName ?? '');

  useEffect(() => {
    if (farmName || resolvedFarmName) return;
    let alive = true;
    supabase.from('farms').select('name').eq('id', farmId).maybeSingle()
      .then(({ data }: { data: { name: string } | null }) => { if (alive && data?.name) setResolvedFarmName(data.name); });
    return () => { alive = false; };
  }, [farmName, farmId, resolvedFarmName]);

  const load = useCallback(async () => {
    try {
      setVets(await fetchContactableVets(farmId));
    } catch {
      setVets([]);
    }
  }, [farmId]);

  useEffect(() => { load(); }, [load]);

  const open = async () => {
    if (!vetUserId) return;
    setOpening(true);
    try {
      const vet = vets?.find((v) => v.vetUserId === vetUserId);
      const conversation = await findOrCreateConversation({
        farmId,
        vetUserId,
        animalId: animalId ?? null,
        subject: animalTag ? `Animal ${animalTag}` : undefined,
      });
      sessionStorage.setItem('dairiq:pending-vet-chat', conversation.id);
      window.dispatchEvent(new CustomEvent('dairiq:open-vet-chat', { detail: conversation.id }));
      onStarted?.();
    } catch {
      toast.error(t('vet.chat.contactFailed'));
    } finally {
      setOpening(false);
    }
  };

  if (vets === null) {
    return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  }

  if (vets.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('vet.chat.noContactableVets')}</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={vetUserId} onValueChange={setVetUserId}>
        <SelectTrigger className="h-9 w-56">
          <SelectValue placeholder={t('vet.farm.selectVet')} />
        </SelectTrigger>
        <SelectContent>
          {vets.map((v) => (
            <SelectItem key={v.vetUserId} value={v.vetUserId}>{v.vetName}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" onClick={open} disabled={opening || !vetUserId}>
        {opening ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-1.5 h-4 w-4" />}
        {t('vet.chat.startChat')}
      </Button>
      {(() => {
        const vet = vets.find((v) => v.vetUserId === vetUserId);
        return vet?.phone ? (
          <Button asChild size="sm" variant="outline">
            <a
              href={whatsappVetLink(vet.phone, resolvedFarmName || 'my farm', vet.vetName, animalTag ?? undefined)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Phone className="mr-1.5 h-4 w-4" />
              {t('vet.chat.whatsapp')}
            </a>
          </Button>
        ) : null;
      })()}
    </div>
  );
}
