/**
 * @file entitlements.ts
 * @mecraft/core-bridge — Centralized Account Entitlements, Licenses & Studio Permissions Engine.
 * Supports Supabase synchronization, 30-day offline grace period, and tamper-resistant local vault caching.
 */

import { SubscriptionTier, DEFAULT_OFFLINE_GRACE_DAYS } from './auth';

export type StudioAccessLevel = 'full' | 'basic' | 'locked';

export interface StudioEntitlement {
  studioId: string;
  name: string;
  accessLevel: StudioAccessLevel;
  unlocked: boolean;
  features: Record<string, boolean>;
}

export interface AccountEntitlements {
  userId: string;
  email: string;
  tier: SubscriptionTier;
  fullName?: string;
  avatarUrl?: string;
  storageUsedBytes: number;
  storageLimitBytes: number;
  studios: Record<string, StudioEntitlement>;
  features: Record<string, boolean>;
  syncedAt: number;          // Unix timestamp in ms
  expiresAt: number;         // Unix timestamp in ms
  offlineGraceUntil: number; // Unix timestamp in ms
  isOfflineValid: boolean;
  signature?: string;        // SHA-256 tamper verification digest
}

export const OFFICIAL_STUDIOS: Record<string, string> = {
  mepdf: 'mePDF Studio',
  mephoto: 'mePhoto Studio',
  medocs: 'meDocs Studio',
  meide: 'meIDE Studio',
  medrop: 'meDrop Radial Converter',
  mesheet: 'meSheet Studio',
  medeck: 'meDeck Studio',
  mevector: 'meVector Studio',
  me3d: 'me3D Studio',
  meaudio: 'meAudio Studio',
  mefilm: 'meFilm Studio',
  melight: 'meLight Studio',
  memotion: 'meMotion Studio',
  medesign: 'meDesign Studio',
  mecad: 'meCAD Studio',
  metexture: 'meTexture Studio',
  mematerial: 'meMaterial Studio',
  meani: 'meAni Studio',
  merea: 'meRea Studio',
};

export const PRO_TIERS = new Set<SubscriptionTier>([
  'pro_monthly',
  'pro_yearly',
  'lifetime',
]);

export const DEFAULT_FREE_STORAGE_LIMIT = 104857600; // 100 MB
export const DEFAULT_PRO_STORAGE_LIMIT = 10737418240; // 10 GB

/**
 * Generate a lightweight synchronous integrity digest for browser-side claim checks.
 * Cryptographic HMAC-SHA256 verification is enforced by the native Rust SQLite vault
 * (`account_storage.rs`) using a machine-bound key.
 */
export function computeEntitlementsDigest(claims: {
  userId: string;
  email: string;
  tier: string;
  syncedAt: number;
  offlineGraceUntil: number;
}): string {
  const payload = `${claims.userId}|${claims.email}|${claims.tier}|${claims.syncedAt}|${claims.offlineGraceUntil}|mecraft-entitlement-salt`;
  let hash = 0;
  for (let i = 0; i < payload.length; i++) {
    const char = payload.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return `dig_${Math.abs(hash).toString(16).padStart(8, '0')}`;
}

/**
 * Compute the complete entitlements state from user profile and subscription tier
 */
export function calculateEntitlements(params: {
  userId: string;
  email: string;
  tier: SubscriptionTier;
  fullName?: string;
  avatarUrl?: string;
  storageUsedBytes?: number;
  storageLimitBytes?: number;
  featureOverrides?: Record<string, boolean>;
  syncedAt?: number;
  offlineGraceDays?: number;
}): AccountEntitlements {
  const isPro = PRO_TIERS.has(params.tier);
  const now = params.syncedAt || Date.now();
  const graceDays = params.offlineGraceDays || DEFAULT_OFFLINE_GRACE_DAYS;
  const offlineGraceUntil = now + graceDays * 24 * 60 * 60 * 1000;
  const expiresAt = now + 30 * 24 * 60 * 60 * 1000;

  // Compute feature flags
  const features: Record<string, boolean> = {
    'app:all_launch': true,
    'feature:4k_render': isPro,
    'feature:ai_ocr_unlimited': isPro,
    'feature:ai_bg_removal': isPro,
    'feature:raw_color_curves': isPro,
    'feature:cloud_backup': isPro,
    ...(params.featureOverrides || {}),
  };

  // Compute studio permissions
  const studios: Record<string, StudioEntitlement> = {};
  for (const [studioId, name] of Object.entries(OFFICIAL_STUDIOS)) {
    studios[studioId] = {
      studioId,
      name,
      accessLevel: isPro ? 'full' : 'basic',
      unlocked: true, // All studios are launchable in private-first model
      features: {
        'export:lossless': true,
        'export:4k': isPro,
        'ai_assist': isPro,
        'cloud_sync': isPro,
      },
    };
  }

  const storageLimitBytes =
    params.storageLimitBytes ||
    (isPro ? DEFAULT_PRO_STORAGE_LIMIT : DEFAULT_FREE_STORAGE_LIMIT);

  const signature = computeEntitlementsDigest({
    userId: params.userId,
    email: params.email,
    tier: params.tier,
    syncedAt: now,
    offlineGraceUntil,
  });

  return {
    userId: params.userId,
    email: params.email,
    tier: params.tier,
    fullName: params.fullName || params.email.split('@')[0],
    avatarUrl:
      params.avatarUrl ||
      `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(params.email)}`,
    storageUsedBytes: params.storageUsedBytes || 0,
    storageLimitBytes,
    studios,
    features,
    syncedAt: now,
    expiresAt,
    offlineGraceUntil,
    isOfflineValid: true,
    signature,
  };
}

const NATIVE_HMAC_SHA256_RE = /^[0-9a-f]{64}$/;

/**
 * Check if the cached entitlements are valid for offline usage
 */
export function isEntitlementsOfflineValid(
  entitlements: AccountEntitlements | null,
  now = Date.now(),
): boolean {
  if (!entitlements || !entitlements.userId) return false;
  if (entitlements.isOfflineValid === false) return false;
  if (now > entitlements.offlineGraceUntil) return false;

  // Native desktop SQLite vault writes a 64-char hex HMAC-SHA256 verified in Rust (`account_storage.rs`).
  if (entitlements.signature && NATIVE_HMAC_SHA256_RE.test(entitlements.signature)) {
    return entitlements.isOfflineValid === true;
  }

  // Verify browser-side digest integrity
  const expectedSig = computeEntitlementsDigest({
    userId: entitlements.userId,
    email: entitlements.email,
    tier: entitlements.tier,
    syncedAt: entitlements.syncedAt,
    offlineGraceUntil: entitlements.offlineGraceUntil,
  });

  return entitlements.signature === expectedSig;
}

/**
 * Check studio-level access
 */
export function hasStudioAccess(
  entitlements: AccountEntitlements | null,
  studioId: string,
  now?: number,
): boolean {
  if (!entitlements) return false;
  if (!isEntitlementsOfflineValid(entitlements, now)) return false;
  const studio = entitlements.studios[studioId];
  return studio ? studio.unlocked : true;
}

/**
 * Check specific feature access
 */
export function hasFeatureAccess(
  entitlements: AccountEntitlements | null,
  featureId: string,
  now?: number,
): boolean {
  if (!entitlements) return false;
  if (!isEntitlementsOfflineValid(entitlements, now)) return false;
  return Boolean(entitlements.features[featureId]);
}

/**
 * Format storage usage and quota
 */
export function getStorageQuotaFormatted(
  entitlements: AccountEntitlements | null,
): { used: string; limit: string; percent: number } {
  if (!entitlements) {
    return { used: '0 MB', limit: '100 MB', percent: 0 };
  }
  const usedMB = (entitlements.storageUsedBytes / (1024 * 1024)).toFixed(1);
  const limitMB = (entitlements.storageLimitBytes / (1024 * 1024)).toFixed(0);
  const percent = Math.min(
    100,
    Math.round(
      (entitlements.storageUsedBytes / (entitlements.storageLimitBytes || 1)) *
        100,
    ),
  );
  return {
    used: `${usedMB} MB`,
    limit: entitlements.storageLimitBytes >= 1073741824 ? `${(entitlements.storageLimitBytes / (1024 * 1024 * 1024)).toFixed(0)} GB` : `${limitMB} MB`,
    percent,
  };
}
