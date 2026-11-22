/**
 * One-off audit (and optional fix) for users whose Role[] doesn't match profile rows.
 *
 * Why: Android previously inferred login mode from profile IDs; if DB has mismatches
 * (e.g., seller row exists but Role.SELLER is missing), users could be routed wrongly.
 *
 * Usage (from Vybekart_Backend):
 *   npx ts-node --transpile-only scripts/audit-role-profile-mismatches.ts
 *
 * Optional fix (explicit opt-in) — SAFE mode only:
 *   APPLY_FIX=true FIX_MODE=add_missing_roles npx ts-node --transpile-only scripts/audit-role-profile-mismatches.ts
 *   APPLY_FIX=true FIX_MODE=ensure_buyer_profiles npx ts-node --transpile-only scripts/audit-role-profile-mismatches.ts
 *
 * FIX_MODE meanings:
 * - add_missing_roles: if a profile row exists, add corresponding role to User.roles
 * - ensure_buyer_profiles: if BUYER role exists but Buyer row is missing, create Buyer + BuyerRating
 *
 * NEVER deletes buyer/seller profiles. `remove_stray_profiles` was removed on purpose
 * (it wiped Buyer rows and caused /buyers/* 404s for active users).
 *
 * Defaults to audit-only (no writes).
 */
import { PrismaClient, Role } from '@prisma/client';

type FixMode = 'add_missing_roles' | 'ensure_buyer_profiles';

function truthyEnv(name: string): boolean {
  return String(process.env[name] || '').trim().toLowerCase() === 'true';
}

function envFixMode(): FixMode | null {
  const raw = String(process.env.FIX_MODE || '').trim();
  if (raw === 'remove_stray_profiles') {
    console.error(
      'FIX_MODE=remove_stray_profiles is DISABLED. Profile deletion is not allowed.\n' +
        'Use FIX_MODE=add_missing_roles or FIX_MODE=ensure_buyer_profiles instead.',
    );
    process.exit(2);
  }
  if (raw === 'add_missing_roles' || raw === 'ensure_buyer_profiles') return raw;
  return null;
}

function hasRole(roles: Role[] | null | undefined, role: Role): boolean {
  return Array.isArray(roles) && roles.includes(role);
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const applyFix = truthyEnv('APPLY_FIX');
  const fixMode = envFixMode();

  if (applyFix && !fixMode) {
    console.error(
      'APPLY_FIX=true requires FIX_MODE=add_missing_roles or FIX_MODE=ensure_buyer_profiles',
    );
    process.exit(2);
  }

  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        phone: true,
        roles: true,
        sellerProfile: { select: { id: true, status: true } },
        buyerProfile: { select: { id: true } },
      },
    });

    const mismatches = users
      .map((u) => {
        const hasSellerProfile = u.sellerProfile != null;
        const hasBuyerProfile = u.buyerProfile != null;
        const hasSeller = hasRole(u.roles, Role.SELLER);
        const hasBuyer = hasRole(u.roles, Role.BUYER);

        const missingSellerRole = hasSellerProfile && !hasSeller;
        const missingBuyerRole = hasBuyerProfile && !hasBuyer;
        const roleButNoSellerProfile = hasSeller && !hasSellerProfile;
        const roleButNoBuyerProfile = hasBuyer && !hasBuyerProfile;

        const any =
          missingSellerRole ||
          missingBuyerRole ||
          roleButNoSellerProfile ||
          roleButNoBuyerProfile;

        return any
          ? {
              ...u,
              missingSellerRole,
              missingBuyerRole,
              roleButNoSellerProfile,
              roleButNoBuyerProfile,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x != null);

    console.log(`Users scanned: ${users.length}`);
    console.log(`Mismatches found: ${mismatches.length}`);

    if (mismatches.length) {
      for (const u of mismatches) {
        console.log('---');
        console.log(
          JSON.stringify(
            {
              id: u.id,
              email: u.email,
              phone: u.phone,
              roles: u.roles,
              sellerProfileId: u.sellerProfile?.id ?? null,
              sellerStatus: u.sellerProfile?.status ?? null,
              buyerProfileId: u.buyerProfile?.id ?? null,
              missingSellerRole: u.missingSellerRole,
              missingBuyerRole: u.missingBuyerRole,
              roleButNoSellerProfile: u.roleButNoSellerProfile,
              roleButNoBuyerProfile: u.roleButNoBuyerProfile,
            },
            null,
            2,
          ),
        );
      }
    }

    if (!applyFix) {
      console.log(
        'Audit only. To fix (no deletes), re-run with APPLY_FIX=true and FIX_MODE=add_missing_roles|ensure_buyer_profiles',
      );
      return;
    }

    if (fixMode === 'add_missing_roles') {
      const actionable = mismatches.filter(
        (u) => u.missingSellerRole || u.missingBuyerRole,
      );
      console.log(`Will add missing roles for ${actionable.length} users`);
      for (const u of actionable) {
        const nextRoles = new Set<Role>(u.roles);
        if (u.missingSellerRole) nextRoles.add(Role.SELLER);
        if (u.missingBuyerRole) nextRoles.add(Role.BUYER);
        await prisma.user.update({
          where: { id: u.id },
          data: { roles: { set: Array.from(nextRoles) } },
        });
        console.log(`Updated roles for user ${u.id}`);
      }
    }

    if (fixMode === 'ensure_buyer_profiles') {
      const actionable = mismatches.filter((u) => u.roleButNoBuyerProfile);
      console.log(`Will create missing Buyer rows for ${actionable.length} users`);
      for (const u of actionable) {
        const buyer = await prisma.buyer.create({
          data: { userId: u.id },
        });
        await prisma.buyerRating.upsert({
          where: { buyerId: buyer.id },
          create: { buyerId: buyer.id },
          update: {},
        });
        console.log(`Created buyer profile ${buyer.id} for user ${u.id}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
