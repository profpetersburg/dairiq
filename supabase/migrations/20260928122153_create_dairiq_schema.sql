/*
# DairiQ — Core Database Schema

## Overview
Creates the complete multi-tenant schema for the DairiQ dairy farm management platform.
Each authenticated user owns their farms and all data is scoped through farm ownership.

## New Tables

1. **farms** — Top-level entity for each farm. Owned by a user.
   - `id`, `name`, `location`, `country`, `currency`, `user_id`, `created_at`

2. **animals** — Individual animal records belonging to a farm.
   - `id`, `farm_id`, `tag`, `name`, `breed`, `sex`, `status`, `birth_date`, `weight`, `group_name`, `dam`, `sire`, `lactation`, `days_in_milk`, `today_milk`, `avg_milk`, `pregnant`, `expected_calving`, `created_at`

3. **milk_records** — Daily milk production entries per animal per session.
   - `id`, `farm_id`, `animal_id`, `date`, `session`, `litres`, `notes`, `created_at`

4. **health_events** — Health events for animals (treatments, vaccinations, etc.).
   - `id`, `farm_id`, `animal_id`, `date`, `event_type`, `description`, `vet`, `status`, `withdrawal_end`, `created_at`

5. **breeding_events** — Breeding events (heat, AI, pregnancy check, calving, dry-off).
   - `id`, `farm_id`, `animal_id`, `date`, `event_type`, `details`, `created_at`

6. **expenses** — Farm expense records.
   - `id`, `farm_id`, `date`, `category`, `description`, `amount`, `created_at`

7. **milk_sales** — Milk sales to customers.
   - `id`, `farm_id`, `date`, `customer`, `litres`, `price_per_litre`, `total`, `payment_status`, `created_at`

8. **farm_tasks** — Task management for farm operations.
   - `id`, `farm_id`, `title`, `assigned_to`, `due_date`, `priority`, `status`, `notes`, `created_at`

## Security
- RLS enabled on ALL tables.
- All tables scoped to `authenticated` users via `auth.uid()` ownership checks.
- Farms are directly owned by users (`user_id = auth.uid()`).
- Child tables (animals, milk_records, etc.) are scoped through farm ownership using EXISTS subqueries.
- 4 separate policies per table (SELECT, INSERT, UPDATE, DELETE).
- Owner columns default to `auth.uid()` so inserts that omit `user_id` still succeed.
*/

-- Farms table
CREATE TABLE IF NOT EXISTS farms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  location text DEFAULT '',
  country text DEFAULT 'Kenya',
  currency text DEFAULT 'KES',
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE farms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_farms" ON farms;
CREATE POLICY "select_own_farms" ON farms FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_farms" ON farms;
CREATE POLICY "insert_own_farms" ON farms FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_farms" ON farms;
CREATE POLICY "update_own_farms" ON farms FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_farms" ON farms;
CREATE POLICY "delete_own_farms" ON farms FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Animals table
CREATE TABLE IF NOT EXISTS animals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  tag text NOT NULL,
  name text DEFAULT '',
  breed text DEFAULT '',
  sex text DEFAULT 'F',
  status text DEFAULT 'Lactating',
  birth_date date,
  weight numeric DEFAULT 0,
  group_name text DEFAULT '',
  dam text DEFAULT '',
  sire text DEFAULT '',
  lactation integer DEFAULT 0,
  days_in_milk integer DEFAULT 0,
  today_milk numeric DEFAULT 0,
  avg_milk numeric DEFAULT 0,
  pregnant boolean DEFAULT false,
  expected_calving date,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE animals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_animals" ON animals;
CREATE POLICY "select_own_animals" ON animals FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = animals.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_animals" ON animals;
CREATE POLICY "insert_own_animals" ON animals FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = animals.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_animals" ON animals;
CREATE POLICY "update_own_animals" ON animals FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = animals.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = animals.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_animals" ON animals;
CREATE POLICY "delete_own_animals" ON animals FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = animals.farm_id AND farms.user_id = auth.uid())
  );

-- Milk records table
CREATE TABLE IF NOT EXISTS milk_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  session text NOT NULL DEFAULT 'Morning',
  litres numeric NOT NULL DEFAULT 0,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE milk_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_milk" ON milk_records;
CREATE POLICY "select_own_milk" ON milk_records FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_records.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_milk" ON milk_records;
CREATE POLICY "insert_own_milk" ON milk_records FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_records.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_milk" ON milk_records;
CREATE POLICY "update_own_milk" ON milk_records FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_records.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_records.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_milk" ON milk_records;
CREATE POLICY "delete_own_milk" ON milk_records FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_records.farm_id AND farms.user_id = auth.uid())
  );

-- Health events table
CREATE TABLE IF NOT EXISTS health_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  event_type text NOT NULL DEFAULT 'Treatment',
  description text DEFAULT '',
  vet text DEFAULT '',
  status text DEFAULT 'Complete',
  withdrawal_end date,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE health_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_health" ON health_events;
CREATE POLICY "select_own_health" ON health_events FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = health_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_health" ON health_events;
CREATE POLICY "insert_own_health" ON health_events FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = health_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_health" ON health_events;
CREATE POLICY "update_own_health" ON health_events FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = health_events.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = health_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_health" ON health_events;
CREATE POLICY "delete_own_health" ON health_events FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = health_events.farm_id AND farms.user_id = auth.uid())
  );

-- Breeding events table
CREATE TABLE IF NOT EXISTS breeding_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  event_type text NOT NULL DEFAULT 'Heat',
  details text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE breeding_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_breeding" ON breeding_events;
CREATE POLICY "select_own_breeding" ON breeding_events FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = breeding_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_breeding" ON breeding_events;
CREATE POLICY "insert_own_breeding" ON breeding_events FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = breeding_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_breeding" ON breeding_events;
CREATE POLICY "update_own_breeding" ON breeding_events FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = breeding_events.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = breeding_events.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_breeding" ON breeding_events;
CREATE POLICY "delete_own_breeding" ON breeding_events FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = breeding_events.farm_id AND farms.user_id = auth.uid())
  );

-- Expenses table
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL DEFAULT 'Other',
  description text DEFAULT '',
  amount numeric NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_expenses" ON expenses;
CREATE POLICY "select_own_expenses" ON expenses FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = expenses.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_expenses" ON expenses;
CREATE POLICY "insert_own_expenses" ON expenses FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = expenses.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_expenses" ON expenses;
CREATE POLICY "update_own_expenses" ON expenses FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = expenses.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = expenses.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_expenses" ON expenses;
CREATE POLICY "delete_own_expenses" ON expenses FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = expenses.farm_id AND farms.user_id = auth.uid())
  );

-- Milk sales table
CREATE TABLE IF NOT EXISTS milk_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  date date NOT NULL DEFAULT CURRENT_DATE,
  customer text NOT NULL DEFAULT '',
  litres numeric NOT NULL DEFAULT 0,
  price_per_litre numeric NOT NULL DEFAULT 0,
  total numeric GENERATED ALWAYS AS (litres * price_per_litre) STORED,
  payment_status text DEFAULT 'Pending',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE milk_sales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_sales" ON milk_sales;
CREATE POLICY "select_own_sales" ON milk_sales FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_sales.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_sales" ON milk_sales;
CREATE POLICY "insert_own_sales" ON milk_sales FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_sales.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_sales" ON milk_sales;
CREATE POLICY "update_own_sales" ON milk_sales FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_sales.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_sales.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_sales" ON milk_sales;
CREATE POLICY "delete_own_sales" ON milk_sales FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = milk_sales.farm_id AND farms.user_id = auth.uid())
  );

-- Farm tasks table
CREATE TABLE IF NOT EXISTS farm_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  title text NOT NULL,
  assigned_to text DEFAULT '',
  due_date date,
  priority text DEFAULT 'Medium',
  status text DEFAULT 'Pending',
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE farm_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_tasks" ON farm_tasks;
CREATE POLICY "select_own_tasks" ON farm_tasks FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_tasks.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_tasks" ON farm_tasks;
CREATE POLICY "insert_own_tasks" ON farm_tasks FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_tasks.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_tasks" ON farm_tasks;
CREATE POLICY "update_own_tasks" ON farm_tasks FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_tasks.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_tasks.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_tasks" ON farm_tasks;
CREATE POLICY "delete_own_tasks" ON farm_tasks FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_tasks.farm_id AND farms.user_id = auth.uid())
  );

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_animals_farm_id ON animals(farm_id);
CREATE INDEX IF NOT EXISTS idx_milk_records_farm_id ON milk_records(farm_id);
CREATE INDEX IF NOT EXISTS idx_milk_records_date ON milk_records(date);
CREATE INDEX IF NOT EXISTS idx_health_events_farm_id ON health_events(farm_id);
CREATE INDEX IF NOT EXISTS idx_breeding_events_farm_id ON breeding_events(farm_id);
CREATE INDEX IF NOT EXISTS idx_expenses_farm_id ON expenses(farm_id);
CREATE INDEX IF NOT EXISTS idx_milk_sales_farm_id ON milk_sales(farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_tasks_farm_id ON farm_tasks(farm_id);
CREATE INDEX IF NOT EXISTS idx_farms_user_id ON farms(user_id);
