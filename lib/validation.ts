'use client';

import { supabase } from '@/lib/supabase';
import { farmDateKey } from '@/lib/farm-date';

export type ValidationLevel = 'BLOCK' | 'CONFIRM' | 'WARN';

export type ValidationIssue = {
  level: ValidationLevel;
  rule: string;
  message: string;
  field?: string;
};

export type ValidationResult = {
  issues: ValidationIssue[];
  canProceed: boolean;
  requiresConfirmation: boolean;
};

export type FarmThresholds = {
  milk_anomaly_pct: number;
  milk_max_litres: number;
  milk_min_litres: number;
  weight_max_kg: number;
  weight_min_kg: number;
  price_max_per_litre: number;
  price_min_per_litre: number;
  expense_max_amount: number;
};

const DEFAULT_THRESHOLDS: FarmThresholds = {
  milk_anomaly_pct: 30,
  milk_max_litres: 60,
  milk_min_litres: 0,
  weight_max_kg: 1200,
  weight_min_kg: 20,
  price_max_per_litre: 200,
  price_min_per_litre: 5,
  expense_max_amount: 1000000,
};

export async function getThresholds(farmId: string): Promise<FarmThresholds> {
  const { data } = await supabase
    .from('farm_thresholds')
    .select('milk_anomaly_pct, milk_max_litres, milk_min_litres, weight_max_kg, weight_min_kg, price_max_per_litre, price_min_per_litre, expense_max_amount')
    .eq('farm_id', farmId)
    .maybeSingle();
  return { ...DEFAULT_THRESHOLDS, ...(data || {}) };
}

function build(issues: ValidationIssue[]): ValidationResult {
  return {
    issues,
    canProceed: !issues.some((i) => i.level === 'BLOCK'),
    requiresConfirmation: issues.some((i) => i.level === 'CONFIRM'),
  };
}

// ============ ANIMAL VALIDATION ============

export type AnimalInput = {
  farmId: string;
  tag: string;
  name?: string;
  breed?: string;
  sex?: string;
  status?: string;
  birthDate?: string;
  weight?: string;
  rfid?: string;
  group?: string;
  dam?: string;
  sire?: string;
};

export async function validateAnimal(input: AnimalInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];

  if (!input.tag || !input.tag.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_tag', message: 'Tag number is required.', field: 'tag' });
  }
  if (!input.name || !input.name.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_name', message: 'Name is required.', field: 'name' });
  }
  if (!input.breed || !input.breed.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_breed', message: 'Breed is required.', field: 'breed' });
  }
  if (!input.sex) {
    issues.push({ level: 'BLOCK', rule: 'required_sex', message: 'Sex is required.', field: 'sex' });
  }
  if (!input.status) {
    issues.push({ level: 'BLOCK', rule: 'required_status', message: 'Status is required.', field: 'status' });
  }
  if (!input.birthDate) {
    issues.push({ level: 'BLOCK', rule: 'required_birth_date', message: 'Birth date is required.', field: 'birthDate' });
  }
  if (!input.weight) {
    issues.push({ level: 'BLOCK', rule: 'required_weight', message: 'Weight is required.', field: 'weight' });
  }
  if (!input.group || !input.group.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_group', message: 'Group is required.', field: 'group' });
  }
  if (!input.dam || !input.dam.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_dam', message: 'Dam (mother tag) is required.', field: 'dam' });
  }
  if (!input.sire || !input.sire.trim()) {
    issues.push({ level: 'BLOCK', rule: 'required_sire', message: 'Sire (father) is required.', field: 'sire' });
  }

  if (input.tag && input.tag.length > 50) {
    issues.push({ level: 'BLOCK', rule: 'tag_length', message: 'Tag must be 50 characters or fewer.', field: 'tag' });
  }

  if (input.rfid) {
    const { data: rfidMatch } = await supabase
      .from('animals')
      .select('id, tag')
      .eq('farm_id', input.farmId)
      .eq('rfid', input.rfid.trim())
      .maybeSingle();
    if (rfidMatch) {
      issues.push({ level: 'BLOCK', rule: 'duplicate_rfid', message: `RFID "${input.rfid}" is already assigned to tag ${rfidMatch.tag}.`, field: 'rfid' });
    }
  }

  if (input.tag) {
    const { data: tagMatch } = await supabase
      .from('animals')
      .select('id, name, status')
      .eq('farm_id', input.farmId)
      .eq('tag', input.tag.trim())
      .maybeSingle();
    if (tagMatch) {
      issues.push({ level: 'BLOCK', rule: 'duplicate_tag', message: `Tag "${input.tag}" already exists for animal "${tagMatch.name || 'Unnamed'}".`, field: 'tag' });
    }
  }

  if (input.weight) {
    const w = parseFloat(input.weight);
    const t = await getThresholds(input.farmId);
    if (isNaN(w) || w < 0) {
      issues.push({ level: 'BLOCK', rule: 'invalid_weight', message: 'Weight must be a valid number.', field: 'weight' });
    } else if (w < t.weight_min_kg) {
      issues.push({ level: 'CONFIRM', rule: 'weight_too_low', message: `Weight ${w}kg is below the typical minimum of ${t.weight_min_kg}kg. Please confirm.`, field: 'weight' });
    } else if (w > t.weight_max_kg) {
      issues.push({ level: 'CONFIRM', rule: 'weight_too_high', message: `Weight ${w}kg is above the typical maximum of ${t.weight_max_kg}kg. Please confirm.`, field: 'weight' });
    }
  }

  if (input.birthDate) {
    const bd = new Date(input.birthDate);
    const now = new Date();
    if (bd > now) {
      issues.push({ level: 'BLOCK', rule: 'birth_future', message: 'Birth date cannot be in the future.', field: 'birthDate' });
    }
    const yearsAgo = (now.getTime() - bd.getTime()) / (1000 * 60 * 60 * 24 * 365);
    if (yearsAgo > 25) {
      issues.push({ level: 'CONFIRM', rule: 'birth_too_old', message: `Birth date ${input.birthDate} makes this animal over 25 years old. Please confirm.`, field: 'birthDate' });
    }
  }

  if (input.status === 'Sold' || input.status === 'Deceased') {
    issues.push({ level: 'WARN', rule: 'inactive_status_new', message: `Creating an animal with status "${input.status}" — this should usually be set after the animal is already in the herd.`, field: 'status' });
  }

  return build(issues);
}

// ============ MILK RECORD VALIDATION ============

export type MilkInput = {
  farmId: string;
  timezone?: string | null;
  animalId?: string;
  date: string;
  session: string;
  litres: string;
};

export async function validateMilk(input: MilkInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];
  const litres = parseFloat(input.litres);
  const t = await getThresholds(input.farmId);

  if (isNaN(litres) || litres <= 0) {
    issues.push({ level: 'BLOCK', rule: 'invalid_litres', message: 'Litres must be a number greater than 0.', field: 'litres' });
    return build(issues);
  }

  if (litres < t.milk_min_litres) {
    issues.push({ level: 'BLOCK', rule: 'milk_below_min', message: `Litres (${litres}) is below the minimum of ${t.milk_min_litres}.`, field: 'litres' });
  }

  if (litres > t.milk_max_litres) {
    issues.push({ level: 'CONFIRM', rule: 'milk_above_max', message: `Recording ${litres}L in a single session is unusually high (max typical: ${t.milk_max_litres}L). Please confirm.`, field: 'litres' });
  }

  if (input.date > farmDateKey(new Date(), input.timezone)) {
    issues.push({ level: 'BLOCK', rule: 'date_future', message: 'Milk date cannot be in the future.', field: 'date' });
  }

  if (input.animalId) {
    const { data: animal } = await supabase
      .from('animals')
      .select('tag, name, status, avg_milk, sold_date, deceased_date')
      .eq('id', input.animalId)
      .maybeSingle();

    if (animal) {
      if (animal.status === 'Sold') {
        issues.push({ level: 'BLOCK', rule: 'milk_on_sold', message: `Cannot record milk for ${animal.tag} — this animal has been sold.`, field: 'animalId' });
      }
      if (animal.status === 'Deceased' || animal.deceased_date) {
        issues.push({ level: 'BLOCK', rule: 'milk_on_deceased', message: `Cannot record milk for ${animal.tag} — this animal is deceased.`, field: 'animalId' });
      }

      // Active withdrawal check
      const { data: withdrawal } = await supabase
        .from('health_events')
        .select('withdrawal_end, event_type')
        .eq('animal_id', input.animalId)
        .eq('status', 'Active')
        .not('withdrawal_end', 'is', null)
        .order('withdrawal_end', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (withdrawal && withdrawal.withdrawal_end) {
        const withdrawalEnd = new Date(withdrawal.withdrawal_end);
        const recDateOnly = new Date(input.date);
        if (recDateOnly <= withdrawalEnd) {
          issues.push({
            level: 'BLOCK',
            rule: 'milk_in_withdrawal',
            message: `Milk from ${animal.tag} is under withdrawal until ${withdrawal.withdrawal_end}. This milk must not enter the saleable tank.`,
            field: 'animalId',
          });
        }
      }

      // Active milk withdrawal from the veterinary module (treatments, vaccinations, procedures)
      const { data: vetWithdrawal } = await supabase
        .from('animal_withdrawal_periods')
        .select('ends_on, source_type, withdrawal_type')
        .eq('animal_id', input.animalId)
        .eq('withdrawal_type', 'MILK')
        .gte('ends_on', input.date)
        .order('ends_on', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (vetWithdrawal) {
        issues.push({
          level: 'BLOCK',
          rule: 'vet_milk_withdrawal',
          message: `Milk from ${animal.tag} is under a veterinary withdrawal period (${vetWithdrawal.source_type.toLowerCase()}) until ${vetWithdrawal.ends_on}. This milk must not enter the saleable tank.`,
          field: 'animalId',
        });
      }

      // Anomaly detection against 7-day average
      if (animal.avg_milk > 0 && litres > animal.avg_milk * (1 + t.milk_anomaly_pct / 100)) {
        const pctAbove = Math.round(((litres / animal.avg_milk - 1) * 100));
        issues.push({
          level: 'CONFIRM',
          rule: 'milk_anomaly',
          message: `${animal.tag} recorded ${litres}L. Her average is ${animal.avg_milk.toFixed(1)}L — that's ${pctAbove}% above average. Please confirm.`,
          field: 'litres',
        });
      }
    }
  }

  // Duplicate check: same animal, same date, same session
  if (input.animalId) {
    const { data: dup } = await supabase
      .from('milk_records')
      .select('id, litres')
      .eq('farm_id', input.farmId)
      .eq('animal_id', input.animalId)
      .eq('date', input.date)
      .eq('session', input.session)
      .maybeSingle();
    if (dup) {
      issues.push({ level: 'CONFIRM', rule: 'duplicate_milk', message: `A ${input.session} recording of ${dup.litres}L already exists for this animal on ${input.date}. Recording again will create a duplicate.`, field: 'session' });
    }
  }

  return build(issues);
}

// ============ HEALTH EVENT VALIDATION ============

export type HealthInput = {
  farmId: string;
  animalId?: string;
  date: string;
  eventType: string;
  status: string;
  withdrawalEnd?: string;
};

export async function validateHealth(input: HealthInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];

  const eventDate = new Date(input.date);
  const now = new Date();
  if (eventDate > now) {
    issues.push({ level: 'BLOCK', rule: 'date_future', message: 'Event date cannot be in the future.', field: 'date' });
  }

  if (input.animalId) {
    const { data: animal } = await supabase
      .from('animals')
      .select('tag, name, status, birth_date, sold_date, deceased_date, created_at')
      .eq('id', input.animalId)
      .maybeSingle();

    if (animal) {
      if (animal.status === 'Sold' || animal.sold_date) {
        issues.push({ level: 'CONFIRM', rule: 'treat_sold', message: `${animal.tag} has been sold. Recording a health event for a sold animal — please confirm.`, field: 'animalId' });
      }
      if (animal.status === 'Deceased' || animal.deceased_date) {
        const deceased = animal.deceased_date || '';
        if (eventDate > new Date(deceased)) {
          issues.push({ level: 'BLOCK', rule: 'treat_after_death', message: `${animal.tag} died on ${deceased}. Cannot record an event after death.`, field: 'date' });
        }
      }
      if (animal.birth_date) {
        const birth = new Date(animal.birth_date);
        if (eventDate < birth) {
          issues.push({ level: 'BLOCK', rule: 'event_before_birth', message: `Event date ${input.date} is before ${animal.tag}'s birth date (${animal.birth_date}).`, field: 'date' });
        }
      }
    }
  }

  // Withdrawal end must be after event date
  if (input.withdrawalEnd && input.status === 'Active') {
    const wd = new Date(input.withdrawalEnd);
    if (wd <= eventDate) {
      issues.push({ level: 'BLOCK', rule: 'withdrawal_before_event', message: 'Withdrawal end date must be after the treatment date.', field: 'withdrawalEnd' });
    }
  }

  return build(issues);
}

// ============ BREEDING EVENT VALIDATION ============

export type BreedingInput = {
  farmId: string;
  animalId?: string;
  date: string;
  eventType: string;
  details?: string;
};

export async function validateBreeding(input: BreedingInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];

  const eventDate = new Date(input.date);
  const now = new Date();
  if (eventDate > now) {
    issues.push({ level: 'BLOCK', rule: 'date_future', message: 'Event date cannot be in the future.', field: 'date' });
  }

  if (input.animalId) {
    const { data: animal } = await supabase
      .from('animals')
      .select('tag, name, sex, status, birth_date, deceased_date, pregnant')
      .eq('id', input.animalId)
      .maybeSingle();

    if (animal) {
      if (animal.sex === 'M' && (input.eventType === 'Pregnancy Check' || input.eventType === 'Calving')) {
        issues.push({ level: 'BLOCK', rule: 'male_pregnancy', message: `${animal.tag} is male — cannot record pregnancy or calving events.`, field: 'animalId' });
      }
      if (animal.birth_date) {
        const birth = new Date(animal.birth_date);
        if (eventDate < birth) {
          issues.push({ level: 'BLOCK', rule: 'event_before_birth', message: `Event date ${input.date} is before ${animal.tag}'s birth date (${animal.birth_date}).`, field: 'date' });
        }
        const ageMonths = (eventDate.getTime() - birth.getTime()) / (1000 * 60 * 60 * 24 * 30);
        if (ageMonths < 12 && (input.eventType === 'AI' || input.eventType === 'Natural Service' || input.eventType === 'Pregnancy Check')) {
          issues.push({ level: 'CONFIRM', rule: 'breeding_too_young', message: `${animal.tag} is only ${Math.round(ageMonths)} months old. Breeding under 12 months is unusual — please confirm.`, field: 'animalId' });
        }
      }
      if (animal.status === 'Sold') {
        issues.push({ level: 'CONFIRM', rule: 'breed_sold', message: `${animal.tag} has been sold. Recording a breeding event for a sold animal — please confirm.`, field: 'animalId' });
      }
      if (animal.deceased_date) {
        const death = new Date(animal.deceased_date);
        if (eventDate > death) {
          issues.push({ level: 'BLOCK', rule: 'breed_after_death', message: `${animal.tag} died on ${animal.deceased_date}. Cannot record an event after death.`, field: 'date' });
        }
      }

      // Pregnancy check after calving: must have a prior breeding/AI
      if (input.eventType === 'Pregnancy Check') {
        const { data: priorBreed } = await supabase
          .from('breeding_events')
          .select('id')
          .eq('animal_id', input.animalId)
          .in('event_type', ['AI', 'Natural Service', 'Heat'])
          .lt('date', input.date)
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!priorBreed) {
          issues.push({ level: 'WARN', rule: 'preg_check_no_breeding', message: `No prior breeding/AI event found for ${animal.tag} before this date. Is this pregnancy check correct?`, field: 'eventType' });
        }
      }

      // Calving: must have prior pregnancy
      if (input.eventType === 'Calving') {
        const { data: priorPreg } = await supabase
          .from('breeding_events')
          .select('id')
          .eq('animal_id', input.animalId)
          .eq('event_type', 'Pregnancy Check')
          .lt('date', input.date)
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!priorPreg) {
          issues.push({ level: 'WARN', rule: 'calving_no_pregnancy', message: `No prior pregnancy check found for ${animal.tag}. Was this calving expected?`, field: 'eventType' });
        }
      }

      // Duplicate check: same animal, same date, same event type
      const { data: dup } = await supabase
        .from('breeding_events')
        .select('id')
        .eq('farm_id', input.farmId)
        .eq('animal_id', input.animalId)
        .eq('date', input.date)
        .eq('event_type', input.eventType)
        .maybeSingle();
      if (dup) {
        issues.push({ level: 'CONFIRM', rule: 'duplicate_breeding', message: `A "${input.eventType}" event already exists for this animal on ${input.date}. Please confirm you want to add another.`, field: 'eventType' });
      }
    }
  }

  return build(issues);
}

// ============ EXPENSE VALIDATION ============

export type ExpenseInput = {
  farmId: string;
  date: string;
  category: string;
  amount: string;
};

export async function validateExpense(input: ExpenseInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];
  const amount = parseFloat(input.amount);
  const t = await getThresholds(input.farmId);

  if (isNaN(amount) || amount <= 0) {
    issues.push({ level: 'BLOCK', rule: 'invalid_amount', message: 'Amount must be a positive number.', field: 'amount' });
    return build(issues);
  }

  if (amount > t.expense_max_amount) {
    issues.push({ level: 'CONFIRM', rule: 'expense_too_high', message: `Amount ${amount.toLocaleString()} is above the typical maximum of ${t.expense_max_amount.toLocaleString()}. Please confirm.`, field: 'amount' });
  }

  const expDate = new Date(input.date);
  const now = new Date();
  if (expDate > now) {
    issues.push({ level: 'BLOCK', rule: 'date_future', message: 'Expense date cannot be in the future.', field: 'date' });
  }

  // Duplicate check: same date, same category, same amount
  const { data: dup } = await supabase
    .from('expenses')
    .select('id')
    .eq('farm_id', input.farmId)
    .eq('date', input.date)
    .eq('category', input.category)
    .eq('amount', amount)
    .maybeSingle();
  if (dup) {
    issues.push({ level: 'CONFIRM', rule: 'duplicate_expense', message: `An expense of ${amount.toLocaleString()} in "${input.category}" on ${input.date} already exists. Please confirm this is not a duplicate.`, field: 'amount' });
  }

  return build(issues);
}

// ============ MILK SALE VALIDATION ============

export type SaleInput = {
  farmId: string;
  date: string;
  litres: string;
  pricePerLitre: string;
  excludeSaleId?: string;
};

export async function validateSale(input: SaleInput): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];
  const litres = parseFloat(input.litres);
  const price = parseFloat(input.pricePerLitre);
  const t = await getThresholds(input.farmId);

  if (isNaN(litres) || litres <= 0) {
    issues.push({ level: 'BLOCK', rule: 'invalid_litres', message: 'Litres must be a positive number.', field: 'litres' });
  }
  if (isNaN(price) || price <= 0) {
    issues.push({ level: 'BLOCK', rule: 'invalid_price', message: 'Price per litre must be a positive number.', field: 'pricePerLitre' });
  }

  if (litres > 0 && price > 0) {
    if (price < t.price_min_per_litre) {
      issues.push({ level: 'CONFIRM', rule: 'price_too_low', message: `Price ${price}/L is below the typical minimum of ${t.price_min_per_litre}/L. Please confirm.`, field: 'pricePerLitre' });
    }
    if (price > t.price_max_per_litre) {
      issues.push({ level: 'CONFIRM', rule: 'price_too_high', message: `Price ${price}/L is above the typical maximum of ${t.price_max_per_litre}/L. Please confirm.`, field: 'pricePerLitre' });
    }

    // Duplicate check: same date, same litres, same price
    let dupQuery = supabase
      .from('milk_sales')
      .select('id')
      .eq('farm_id', input.farmId)
      .eq('date', input.date)
      .eq('litres', litres)
      .eq('price_per_litre', price);
    if (input.excludeSaleId) {
      dupQuery = dupQuery.neq('id', input.excludeSaleId);
    }
    const { data: dup } = await dupQuery.maybeSingle();
    if (dup) {
      issues.push({ level: 'CONFIRM', rule: 'duplicate_sale', message: `A sale of ${litres}L at ${price}/L on ${input.date} already exists. Please confirm this is not a duplicate.`, field: 'litres' });
    }

    // Milk availability check: total recorded milk up to sale date vs total already sold
    const [milkRes, soldRes] = await Promise.all([
      supabase.from('milk_records').select('litres').eq('farm_id', input.farmId).lte('date', input.date),
      supabase.from('milk_sales').select('litres').eq('farm_id', input.farmId).lte('date', input.date),
    ]);

    const totalRecorded = (milkRes.data || []).reduce((s, r) => s + (Number(r.litres) || 0), 0);
    let totalSold = (soldRes.data || []).reduce((s, r) => s + (Number(r.litres) || 0), 0);

    // When editing, subtract the existing sale's litres since we're replacing it
    if (input.excludeSaleId) {
      const { data: existingSale } = await supabase
        .from('milk_sales')
        .select('litres')
        .eq('id', input.excludeSaleId)
        .maybeSingle();
      if (existingSale) {
        totalSold -= Number(existingSale.litres) || 0;
      }
    }

    const availableMilk = totalRecorded - totalSold;

    if (litres > availableMilk) {
      if (availableMilk <= 0) {
        issues.push({
          level: 'BLOCK',
          rule: 'no_milk_available',
          message: `No milk available to sell. You have recorded ${totalRecorded.toLocaleString()}L total and already sold ${totalSold.toLocaleString()}L.`,
          field: 'litres',
        });
      } else {
        issues.push({
          level: 'BLOCK',
          rule: 'sale_exceeds_milk',
          message: `Cannot sell ${litres.toLocaleString()}L — only ${availableMilk.toLocaleString()}L of unsold milk is available (recorded: ${totalRecorded.toLocaleString()}L, already sold: ${totalSold.toLocaleString()}L).`,
          field: 'litres',
        });
      }
    }
  }

  const saleDate = new Date(input.date);
  const now = new Date();
  if (saleDate > now) {
    issues.push({ level: 'BLOCK', rule: 'date_future', message: 'Sale date cannot be in the future.', field: 'date' });
  }

  return build(issues);
}

// ============ AUDIT LOG HELPER ============

export async function logAudit(params: {
  farmId: string;
  userId?: string;
  tableName: string;
  recordId?: string;
  action: string;
  previousValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  reason?: string;
}) {
  await supabase.from('audit_log').insert({
    farm_id: params.farmId,
    user_id: params.userId || null,
    table_name: params.tableName,
    record_id: params.recordId || null,
    action: params.action,
    previous_value: params.previousValue || null,
    new_value: params.newValue || null,
    reason: params.reason || '',
  });
}

export async function logOverride(params: {
  farmId: string;
  userId?: string;
  tableName: string;
  recordId?: string;
  validationType: string;
  ruleName: string;
  fieldValue?: Record<string, unknown>;
  reason?: string;
}) {
  await supabase.from('validation_overrides').insert({
    farm_id: params.farmId,
    user_id: params.userId || null,
    table_name: params.tableName,
    record_id: params.recordId || null,
    validation_type: params.validationType,
    rule_name: params.ruleName,
    field_value: params.fieldValue || null,
    reason: params.reason || '',
  });
}
