import { supabase } from './supabase';

export type AlertType =
  | 'low_feed'
  | 'pregnancy_confirmed'
  | 'calving_recorded'
  | 'expected_calving_near'
  | 'health_treatment'
  | 'low_milk_production'
  | 'animal_status_change';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export async function sendFarmAlert(
  farmId: string,
  alertType: AlertType,
  subject: string,
  message: string,
): Promise<{ success: boolean; emailSent: boolean; error?: string }> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { success: false, emailSent: false, error: 'No session' };
    }

    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/send-alert-email`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          apikey: SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ farmId, alertType, subject, message }),
      },
    );

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return { success: false, emailSent: false, error: err.error || `HTTP ${response.status}` };
    }

    const result = await response.json();
    return {
      success: result.success ?? false,
      emailSent: result.emailSent ?? false,
      error: result.emailError,
    };
  } catch (e: any) {
    return { success: false, emailSent: false, error: e.message };
  }
}
