import * as React from "react";
import { toast } from "@/hooks/use-toast";
import type { CartItem, CartStateV1 } from "./cartTypes";

export type CartPriceUpdate = {
  productId: string;
  buyerId?: string;
  unitPrice: number;
  originalUnitPrice?: number;
  buyerInventoryId?: string;
};

type CartContextValue = {
  buyerId: string | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  addItem: (item: Omit<CartItem, "quantity">, qty?: number) => void;
  syncItemPrices: (updates: CartPriceUpdate[]) => void;
  setQuantity: (productId: string, qty: number, buyerId?: string) => void;
  removeItem: (productId: string, buyerId?: string) => void;
  clear: () => void;
};

const CartContext = React.createContext<CartContextValue | null>(null);

function keyForBuyer(buyerId: string | null) {
  return `jimatshop_cart_v1:${buyerId ?? "none"}`;
}

function safeParse(json: string | null): CartStateV1 | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as CartStateV1;
    if (!v || v.version !== 1 || !Array.isArray(v.items)) return null;
    return v;
  } catch {
    return null;
  }
}

function normalizeQty(qty: number) {
  if (!Number.isFinite(qty)) return 1;
  return Math.max(1, Math.min(999, Math.floor(qty)));
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  // buyerId is now optional - will be determined from nearby buyers at checkout
  const [buyerId] = React.useState<string | null>(null);
  const [items, setItems] = React.useState<CartItem[]>([]);

  // Load cart on mount (no buyerId scoping - single cart for all nearby buyers)
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(keyForBuyer(null));
      const parsed = safeParse(raw);
      setItems(parsed?.items ?? []);
    } catch {
      setItems([]);
    }
  }, []);

  // Persist cart (no buyerId scoping)
  React.useEffect(() => {
    try {
      const state: CartStateV1 = {
        version: 1,
        buyerId: null, // No buyer selection - determined at checkout
        items,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(keyForBuyer(null), JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [items]);

  const addItem = React.useCallback(
    (item: Omit<CartItem, "quantity">, qty: number = 1) => {
      const addQty = normalizeQty(qty);

      setItems((prev) => {
        // Find existing item matching both productId and buyerId (if provided)
        // This ensures products from different buyers are kept separate
        const idx = prev.findIndex((p) => 
          p.productId === item.productId && 
          (item.buyerId ? p.buyerId === item.buyerId : !p.buyerId)
        );
        if (idx === -1) return [...prev, { ...item, quantity: addQty }];
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          ...item,
          buyerInventoryId: item.buyerInventoryId ?? next[idx].buyerInventoryId,
          buyerName: item.buyerName ?? next[idx].buyerName,
          quantity: normalizeQty(next[idx].quantity + addQty),
        };
        return next;
      });

      toast({
        title: "Added to cart",
        description: `${item.name} ×${addQty}`,
      });
    },
    [],
  );

  const syncItemPrices = React.useCallback((updates: CartPriceUpdate[]) => {
    if (!updates || updates.length === 0) return;

    setItems((prev) => {
      let changed = false;
      const next = prev.map((p) => {
        const match = updates.find(
          (u) =>
            u.productId === p.productId &&
            (u.buyerId ? p.buyerId === u.buyerId || !p.buyerId : !p.buyerId),
        );
        if (!match || !Number.isFinite(match.unitPrice) || match.unitPrice <= 0) {
          return p;
        }

        const nextOriginal =
          match.originalUnitPrice != null &&
          Number.isFinite(match.originalUnitPrice) &&
          match.originalUnitPrice > match.unitPrice
            ? match.originalUnitPrice
            : undefined;
        const nextInvId = match.buyerInventoryId ?? p.buyerInventoryId;

        if (
          p.unitPrice === match.unitPrice &&
          p.originalUnitPrice === nextOriginal &&
          p.buyerInventoryId === nextInvId
        ) {
          return p;
        }

        changed = true;
        return {
          ...p,
          unitPrice: match.unitPrice,
          originalUnitPrice: nextOriginal,
          buyerInventoryId: nextInvId,
        };
      });

      return changed ? next : prev;
    });
  }, []);

  const setQuantity = React.useCallback((productId: string, qty: number, buyerId?: string) => {
    const q = Math.max(0, Math.min(999, Math.floor(qty)));
    setItems((prev) => {
      if (q <= 0) {
        return prev.filter((p) =>
          buyerId ? !(p.productId === productId && p.buyerId === buyerId) : p.productId !== productId
        );
      }
      return prev.map((p) => {
        const matches = buyerId
          ? p.productId === productId && p.buyerId === buyerId
          : p.productId === productId;
        return matches ? { ...p, quantity: q } : p;
      });
    });
  }, []);

  const removeItem = React.useCallback((productId: string, buyerId?: string) => {
    setItems((prev) =>
      prev.filter((p) =>
        buyerId ? !(p.productId === productId && p.buyerId === buyerId) : p.productId !== productId
      )
    );
  }, []);

  const clear = React.useCallback(() => setItems([]), []);

  const itemCount = React.useMemo(() => items.reduce((sum, it) => sum + (it.quantity || 0), 0), [items]);
  const subtotal = React.useMemo(
    () => items.reduce((sum, it) => sum + (it.unitPrice || 0) * (it.quantity || 0), 0),
    [items],
  );

  const value: CartContextValue = React.useMemo(
    () => ({
      buyerId,
      items,
      itemCount,
      subtotal,
      addItem,
      syncItemPrices,
      setQuantity,
      removeItem,
      clear,
    }),
    [buyerId, items, itemCount, subtotal, addItem, syncItemPrices, setQuantity, removeItem, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within <CartProvider />");
  return ctx;
}


