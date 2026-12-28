import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  CustomerAddressView,
  CustomerProfileView,
  CustomerWishlistItemView,
  StorefrontLoginCustomerInput,
  StorefrontRegisterCustomerInput,
} from '@ferqora/sdk';
import { useStorefront } from '../theme/ThemeContext';
import { useCart } from '../cart/CartContext';

const CUSTOMER_TOKEN_STORAGE_KEY = 'ferqora.storefront.customer.token.v1';

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(CUSTOMER_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(CUSTOMER_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(CUSTOMER_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

export interface CustomerAuthContextValue {
  readonly customer: CustomerProfileView | null;
  readonly token: string | null;
  readonly loading: boolean;
  readonly addresses: readonly CustomerAddressView[];
  readonly wishlist: readonly CustomerWishlistItemView[];
  readonly login: (input: StorefrontLoginCustomerInput) => Promise<CustomerProfileView>;
  readonly register: (input: StorefrontRegisterCustomerInput) => Promise<CustomerProfileView>;
  readonly logout: () => Promise<void>;
  readonly refreshProfile: () => Promise<void>;
  readonly refreshAddresses: () => Promise<void>;
  readonly refreshWishlist: () => Promise<void>;
  readonly toggleWishlist: (productId: string, variantId?: string | null) => Promise<boolean>;
  readonly isWishlisted: (productId: string) => boolean;
}

const CustomerAuthContext = createContext<CustomerAuthContextValue | null>(null);

export function CustomerAuthProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { client, configReady } = useStorefront();
  const { cart, cartToken } = useCart();

  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [customer, setCustomer] = useState<CustomerProfileView | null>(null);
  const [addresses, setAddresses] = useState<readonly CustomerAddressView[]>([]);
  const [wishlist, setWishlist] = useState<readonly CustomerWishlistItemView[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(token));

  const hydrateAccountData = useCallback(
    async (activeToken: string) => {
      if (typeof client.storefrontGetCustomerMe !== 'function') return;
      try {
        const profile = await client.storefrontGetCustomerMe(activeToken);
        setCustomer(profile);
        const [addrRes, wishRes] = await Promise.all([
          typeof client.storefrontListMyAddresses === 'function'
            ? client.storefrontListMyAddresses(activeToken).catch(() => ({ items: [] as CustomerAddressView[] }))
            : Promise.resolve({ items: [] as CustomerAddressView[] }),
          typeof client.storefrontListMyWishlist === 'function'
            ? client.storefrontListMyWishlist(activeToken).catch(() => ({ items: [] as CustomerWishlistItemView[] }))
            : Promise.resolve({ items: [] as CustomerWishlistItemView[] }),
        ]);
        setAddresses(addrRes.items);
        setWishlist(wishRes.items);
      } catch {
        // Session expired or revoked: clear token cleanly
        writeStoredToken(null);
        setToken(null);
        setCustomer(null);
        setAddresses([]);
        setWishlist([]);
      } finally {
        setLoading(false);
      }
    },
    [client]
  );

  useEffect(() => {
    if (!configReady) return;
    if (!token) {
      setLoading(false);
      return;
    }
    void hydrateAccountData(token);
  }, [configReady, hydrateAccountData, token]);

  const transferActiveGuestCart = useCallback(
    async (customerToken: string) => {
      if (!cart?.id || !cartToken || typeof client.storefrontTransferCart !== 'function') return;
      try {
        await client.storefrontTransferCart(cart.id, cartToken, customerToken);
      } catch {
        // Non-blocking best-effort cart ownership transfer
      }
    },
    [cart?.id, cartToken, client]
  );

  const login = useCallback(
    async (input: StorefrontLoginCustomerInput): Promise<CustomerProfileView> => {
      const res = await client.storefrontLoginCustomer(input);
      writeStoredToken(res.access_token);
      setToken(res.access_token);
      setCustomer(res.customer);
      await transferActiveGuestCart(res.access_token);
      await hydrateAccountData(res.access_token);
      return res.customer;
    },
    [client, hydrateAccountData, transferActiveGuestCart]
  );

  const register = useCallback(
    async (input: StorefrontRegisterCustomerInput): Promise<CustomerProfileView> => {
      const res = await client.storefrontRegisterCustomer(input);
      writeStoredToken(res.access_token);
      setToken(res.access_token);
      setCustomer(res.customer);
      await transferActiveGuestCart(res.access_token);
      await hydrateAccountData(res.access_token);
      return res.customer;
    },
    [client, hydrateAccountData, transferActiveGuestCart]
  );

  const logout = useCallback(async () => {
    const activeToken = token;
    writeStoredToken(null);
    setToken(null);
    setCustomer(null);
    setAddresses([]);
    setWishlist([]);
    if (activeToken && typeof client.storefrontLogoutCustomer === 'function') {
      try {
        await client.storefrontLogoutCustomer(activeToken);
      } catch {
        // Session already cleared locally
      }
    }
  }, [client, token]);

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    await hydrateAccountData(token);
  }, [hydrateAccountData, token]);

  const refreshAddresses = useCallback(async () => {
    if (!token || typeof client.storefrontListMyAddresses !== 'function') return;
    const res = await client.storefrontListMyAddresses(token);
    setAddresses(res.items);
  }, [client, token]);

  const refreshWishlist = useCallback(async () => {
    if (!token || typeof client.storefrontListMyWishlist !== 'function') return;
    const res = await client.storefrontListMyWishlist(token);
    setWishlist(res.items);
  }, [client, token]);

  const toggleWishlist = useCallback(
    async (productId: string, variantId?: string | null): Promise<boolean> => {
      if (!token) return false;
      const exists = wishlist.some((w) => w.product_id === productId);
      if (exists) {
        await client.storefrontRemoveMyWishlist(token, productId);
        setWishlist((prev) => prev.filter((w) => w.product_id !== productId));
        return false;
      }
      await client.storefrontAddMyWishlist(token, { product_id: productId, variant_id: variantId });
      await refreshWishlist();
      return true;
    },
    [client, refreshWishlist, token, wishlist]
  );

  const isWishlisted = useCallback(
    (productId: string) => wishlist.some((w) => w.product_id === productId),
    [wishlist]
  );

  const value = useMemo<CustomerAuthContextValue>(
    () => ({
      customer,
      token,
      loading,
      addresses,
      wishlist,
      login,
      register,
      logout,
      refreshProfile,
      refreshAddresses,
      refreshWishlist,
      toggleWishlist,
      isWishlisted,
    }),
    [
      addresses,
      customer,
      isWishlisted,
      loading,
      login,
      logout,
      refreshAddresses,
      refreshProfile,
      refreshWishlist,
      register,
      toggleWishlist,
      token,
      wishlist,
    ]
  );

  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
}

const FALLBACK_AUTH: CustomerAuthContextValue = {
  customer: null,
  token: null,
  loading: false,
  addresses: [],
  wishlist: [],
  login: async () => {
    throw new Error('CustomerAuthProvider missing');
  },
  register: async () => {
    throw new Error('CustomerAuthProvider missing');
  },
  logout: async () => {},
  refreshProfile: async () => {},
  refreshAddresses: async () => {},
  refreshWishlist: async () => {},
  toggleWishlist: async () => false,
  isWishlisted: () => false,
};

export function useCustomerAuth(): CustomerAuthContextValue {
  return useContext(CustomerAuthContext) ?? FALLBACK_AUTH;
}
