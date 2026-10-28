'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';

const STORAGE_KEY = 'dairiq_marketplace_basket';

export type BasketLine = {
  productId: string;
  supplierId: string;
  supplierName: string;
  name: string;
  unit: string;
  packSize: number | null;
  unitPrice: number;
  quantity: number;
  imagePath: string | null;
  minOrderQty: number | null;
  maxOrderQty: number | null;
  stockAvailable: number;
  currency: string;
};

export type Basket = {
  supplierId: string;
  supplierName: string;
  currency: string;
  lines: BasketLine[];
};

type BasketContextType = {
  basket: Basket | null;
  itemCount: number;
  subtotal: number;
  addItem: (line: Omit<BasketLine, 'quantity'>, quantity: number) => 'added' | 'supplier-conflict';
  replaceBasket: (line: Omit<BasketLine, 'quantity'>, quantity: number) => void;
  setQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearBasket: () => void;
  loaded: boolean;
};

const BasketContext = createContext<BasketContextType>({
  basket: null,
  itemCount: 0,
  subtotal: 0,
  addItem: () => 'added',
  replaceBasket: () => {},
  setQuantity: () => {},
  removeItem: () => {},
  clearBasket: () => {},
  loaded: false,
});

function readStoredBasket(): Basket | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Basket;
    if (!parsed?.supplierId || !Array.isArray(parsed.lines)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clamp(line: BasketLine, quantity: number): number {
  const min = line.minOrderQty && line.minOrderQty > 0 ? line.minOrderQty : 1;
  const ceiling = Math.min(
    line.maxOrderQty && line.maxOrderQty > 0 ? line.maxOrderQty : Infinity,
    line.stockAvailable > 0 ? line.stockAvailable : Infinity
  );
  const bounded = Math.min(Math.max(quantity, min), ceiling === Infinity ? quantity : ceiling);
  return Math.max(bounded, 0);
}

export function BasketProvider({ children }: { children: ReactNode }) {
  const [basket, setBasket] = useState<Basket | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setBasket(readStoredBasket());
    setLoaded(true);
  }, []);

  const persist = useCallback((next: Basket | null) => {
    setBasket(next);
    if (typeof window === 'undefined') return;
    if (!next || next.lines.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  }, []);

  const addItem = useCallback<BasketContextType['addItem']>(
    (line, quantity) => {
      if (basket && basket.supplierId !== line.supplierId) return 'supplier-conflict';
      const nextLine: BasketLine = { ...line, quantity: clamp({ ...line, quantity }, quantity) };
      const existing = basket?.lines.find((l) => l.productId === line.productId);
      const lines = existing
        ? basket!.lines.map((l) =>
            l.productId === line.productId
              ? { ...nextLine, quantity: clamp(nextLine, l.quantity + quantity) }
              : l
          )
        : [...(basket?.lines ?? []), nextLine];
      persist({
        supplierId: line.supplierId,
        supplierName: line.supplierName,
        currency: line.currency,
        lines,
      });
      return 'added';
    },
    [basket, persist]
  );

  const replaceBasket = useCallback<BasketContextType['replaceBasket']>(
    (line, quantity) => {
      const nextLine: BasketLine = { ...line, quantity: clamp({ ...line, quantity }, quantity) };
      persist({ supplierId: line.supplierId, supplierName: line.supplierName, currency: line.currency, lines: [nextLine] });
    },
    [persist]
  );

  const setQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (!basket) return;
      const lines = basket.lines
        .map((l) => (l.productId === productId ? { ...l, quantity: clamp(l, quantity) } : l))
        .filter((l) => l.quantity > 0);
      persist(lines.length === 0 ? null : { ...basket, lines });
    },
    [basket, persist]
  );

  const removeItem = useCallback(
    (productId: string) => {
      if (!basket) return;
      const lines = basket.lines.filter((l) => l.productId !== productId);
      persist(lines.length === 0 ? null : { ...basket, lines });
    },
    [basket, persist]
  );

  const clearBasket = useCallback(() => persist(null), [persist]);

  const itemCount = basket?.lines.length ?? 0;
  const subtotal = useMemo(
    () => (basket?.lines ?? []).reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
    [basket]
  );

  const value = useMemo(
    () => ({
      basket,
      itemCount,
      subtotal,
      addItem,
      replaceBasket,
      setQuantity,
      removeItem,
      clearBasket,
      loaded,
    }),
    [basket, itemCount, subtotal, addItem, replaceBasket, setQuantity, removeItem, clearBasket, loaded]
  );

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket() {
  return useContext(BasketContext);
}
