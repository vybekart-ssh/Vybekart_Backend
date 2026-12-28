import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import {
  Role,
  StreamReplayStatus,
  StreamVisibility,
  VerificationStatus,
} from '@prisma/client';
import { archiveNotExpiredWhere } from '../streams/archive-retention.util';
import { resolveStreamThumbnail } from '../streams/stream-thumbnail.util';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateBuyerProfileDto } from './dto/update-buyer-profile.dto';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { RatingsService } from '../ratings/ratings.service';
import { SupabaseStorageService } from '../storage/supabase-storage.service';
import { parseBirthDate } from '../common/utils/birth-date.util';

const AVATAR_IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

@Injectable()
export class BuyersService {
  constructor(
    private prisma: PrismaService,
    private ratings: RatingsService,
    private supabaseStorage: SupabaseStorageService,
  ) {}

  /**
   * BUYER-role users must always have a Buyer row. Recreate if missing so
   * profile/feed/following do not 404 after accidental profile deletion.
   */
  private async requireBuyer(userId: string) {
    const existing = await this.prisma.buyer.findUnique({ where: { userId } });
    if (existing) return existing;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, roles: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.roles?.includes(Role.BUYER)) {
      throw new NotFoundException('Buyer profile not found');
    }

    const buyer = await this.prisma.buyer.create({
      data: { userId },
    });
    await this.prisma.buyerRating.upsert({
      where: { buyerId: buyer.id },
      create: { buyerId: buyer.id },
      update: {},
    });
    return buyer;
  }

  async findOne(userId: string) {
    await this.requireBuyer(userId);
    const buyer = await this.prisma.buyer.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            firstName: true,
            middleName: true,
            lastName: true,
            email: true,
            phone: true,
            avatarUrl: true,
            birthDate: true,
            createdAt: true,
          },
        },
        orders: { orderBy: { createdAt: 'desc' }, take: 20, include: { items: { include: { product: true } } } },
      },
    });

    if (!buyer) throw new NotFoundException('Buyer profile not found');
    return buyer;
  }

  async updateProfile(userId: string, dto: UpdateBuyerProfileDto) {
    await this.requireBuyer(userId);

    const firstName = dto.firstName?.trim() ?? '';
    const middleName = dto.middleName?.trim() || null;
    const lastName = dto.lastName?.trim() ?? '';
    const legacyName = dto.name?.trim();

    let resolvedFirst = firstName;
    let resolvedMiddle = middleName;
    let resolvedLast = lastName;
    if (!resolvedFirst && !resolvedLast && legacyName) {
      const parts = legacyName.split(/\s+/).filter(Boolean);
      resolvedFirst = parts[0] ?? '';
      resolvedLast = parts.length > 1 ? parts[parts.length - 1] : resolvedFirst;
      resolvedMiddle =
        parts.length > 2 ? parts.slice(1, -1).join(' ') : null;
    }

    if (!resolvedFirst || !resolvedLast) {
      throw new BadRequestException('First name and last name are required');
    }
    const birthDate = dto.birthDate ? parseBirthDate(dto.birthDate) : undefined;

    const fullName = [resolvedFirst, resolvedMiddle, resolvedLast]
      .filter(Boolean)
      .join(' ');

    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        name: fullName,
        firstName: resolvedFirst,
        middleName: resolvedMiddle,
        lastName: resolvedLast,
        ...(birthDate && { birthDate }),
      },
      select: {
        id: true,
        name: true,
        firstName: true,
        middleName: true,
        lastName: true,
        email: true,
        phone: true,
        avatarUrl: true,
        birthDate: true,
        createdAt: true,
      },
    });
    return { success: true, user };
  }

  async uploadAvatar(userId: string, file?: Express.Multer.File) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Image file is required');
    }
    await this.requireBuyer(userId);

    const mime = (file.mimetype ?? '').toLowerCase();
    const ext = AVATAR_IMAGE_MIME_EXT[mime];
    if (!ext) {
      throw new BadRequestException('Image must be JPEG, PNG, WebP, or GIF');
    }

    const bucket = this.supabaseStorage.publicBucket();
    const fname = `avatar-${Date.now()}${ext}`;
    const objectKey = `vybekart-images/avatars/${userId}/${fname}`;
    const { publicUrl: url } = await this.supabaseStorage.uploadPublicObject({
      bucket,
      objectKey,
      contentType: mime,
      bytes: file.buffer,
      cacheControlSeconds: 60 * 60 * 24 * 30,
      upsert: true,
    });

    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: url },
      select: {
        id: true,
        name: true,
        firstName: true,
        middleName: true,
        lastName: true,
        email: true,
        phone: true,
        avatarUrl: true,
        birthDate: true,
      },
    });
    return { avatarUrl: url, user };
  }

  async getFeed(userId: string) {
    const buyer = await this.requireBuyer(userId);
    const blockedSellerIds = await this.blockedSellerIds(buyer.id);
    const hideBlocked =
      blockedSellerIds.length > 0
        ? { sellerId: { notIn: blockedSellerIds } }
        : {};

    const now = new Date();
    const [
      upcomingLive,
      archivedLives,
      recentlyViewed,
      recommendedProducts,
      promoVideos,
    ] = await Promise.all([
      this.prisma.stream.findMany({
          where: {
            isLive: false,
            endedAt: null,
            startedAt: { gt: now },
            visibility: StreamVisibility.PUBLIC,
            ...hideBlocked,
          },
          orderBy: { startedAt: 'asc' },
          take: 20,
          include: { seller: { select: { businessName: true, id: true } } },
        }),
      this.prisma.stream.findMany({
          where: {
            isLive: false,
            endedAt: { not: null },
            replayUrl: { not: null },
            replayStatus: StreamReplayStatus.READY,
            visibility: StreamVisibility.PUBLIC,
            ...archiveNotExpiredWhere(now),
            ...hideBlocked,
          },
          orderBy: { endedAt: 'desc' },
          take: 20,
          select: {
            id: true,
            title: true,
            thumbnailUrl: true,
            endedAt: true,
            replayUrl: true,
            replayDurationSec: true,
            archiveExpiresAt: true,
            archiveRetentionHours: true,
            seller: { select: { id: true, businessName: true, logoUrl: true } },
            streamProducts: {
              orderBy: { sortOrder: 'asc' },
              take: 1,
              select: {
                product: { select: { images: true } },
              },
            },
          },
        }),
      this.prisma.recentlyViewedProduct.findMany({
          where: {
            buyerId: buyer.id,
            ...(blockedSellerIds.length > 0
              ? { product: { sellerId: { notIn: blockedSellerIds } } }
              : {}),
          },
          orderBy: { viewedAt: 'desc' },
          take: 10,
          include: {
            product: {
              select: {
                id: true,
                name: true,
                price: true,
                images: true,
                seller: { select: { businessName: true } },
              },
            },
          },
        }),
      this.prisma.product.findMany({
          where: {
            status: 'ACTIVE',
            ...(blockedSellerIds.length > 0
              ? { sellerId: { notIn: blockedSellerIds } }
              : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            name: true,
            price: true,
            images: true,
            seller: { select: { businessName: true } },
          },
        }),
      this.prisma.promoVideo.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          take: 50,
          select: {
            id: true,
            title: true,
            youtubeUrl: true,
            youtubeVideoId: true,
            thumbnailUrl: true,
            description: true,
            sortOrder: true,
          },
        }),
    ]);

    return {
      upcomingLive,
      archivedLives: archivedLives.map((s) => {
        const { streamProducts, ...rest } = s;
        return {
          ...rest,
          thumbnailUrl: resolveStreamThumbnail({
            firstProductImages: streamProducts?.[0]?.product?.images,
            thumbnailUrl: s.thumbnailUrl,
            sellerLogoUrl: s.seller?.logoUrl,
          }),
        };
      }),
      recentlyViewed: recentlyViewed.map((rv) => ({
        id: rv.id,
        viewedAt: rv.viewedAt,
        product: rv.product,
      })),
      recommendedProducts,
      promoVideos,
    };
  }

  async getNotifications(userId: string, category?: string) {
    const buyer = await this.requireBuyer(userId);

    return this.prisma.notification.findMany({
      where: {
        buyerId: buyer.id,
        ...(category
          ? { category: category.toUpperCase() as any }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const buyer = await this.requireBuyer(userId);

    const notif = await this.prisma.notification.findFirst({
      where: { id: notificationId, buyerId: buyer.id },
    });
    if (!notif) throw new NotFoundException('Notification not found');

    return this.prisma.notification.update({
      where: { id: notif.id },
      data: { isRead: true },
    });
  }

  async markAllNotificationsRead(userId: string) {
    const buyer = await this.requireBuyer(userId);

    await this.prisma.notification.updateMany({
      where: { buyerId: buyer.id, isRead: false },
      data: { isRead: true },
    });

    return { success: true };
  }

  async getReferrals(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const code = user.id.replace(/-/g, '').slice(0, 6).toUpperCase();
    return {
      code,
      inviteReward: 100,
      friendReward: 80,
      steps: [
        'Send an invite to a friend.',
        'Your friend signs up.',
        "You'll both get rewards",
      ],
      inviteText: `Use my Vybekart referral code ${code} and get ₹80 off on your first purchase.`,
    };
  }

  async applyReferral(userId: string, code: string) {
    if (!code || code.trim().length < 4) {
      throw new BadRequestException('Invalid referral code');
    }
    const normalized = code.trim().toUpperCase();
    const ownCode = userId.replace(/-/g, '').slice(0, 6).toUpperCase();
    if (normalized === ownCode) {
      throw new BadRequestException('You cannot apply your own referral code');
    }
    return {
      success: true,
      discount: 80,
      message: 'Referral code applied successfully',
    };
  }

  async getHelpSupport(userId: string) {
    const buyer = await this.requireBuyer(userId);

    const [recentOrders, faqs] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where: { buyerId: buyer.id },
        include: { items: { include: { product: true } } },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      this.prisma.faq.findMany({
        orderBy: { sortOrder: 'asc' },
        take: 12,
      }),
    ]);

    const accountTopics = faqs.filter((f) =>
      /(password|account|login|profile)/i.test(f.question),
    );
    const orderTopics = faqs.filter((f) =>
      /(order|return|exchange|refund|delivery)/i.test(f.question),
    );

    return {
      recentOrders,
      topics: {
        account: accountTopics.length ? accountTopics : faqs.slice(0, 2),
        orders: orderTopics.length ? orderTopics : faqs.slice(2, 5),
      },
    };
  }

  async listAddresses(userId: string) {
    await this.cleanupDuplicateAddresses(userId);
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async createAddress(userId: string, dto: CreateAddressDto) {
    const payload = this.normalizeAddressPayload(dto);
    const duplicate = await this.findDuplicateAddress(userId, payload);
    if (duplicate) {
      throw new BadRequestException('This address is already saved');
    }
    if (payload.isDefault) {
      await this.prisma.address.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
    }
    return this.prisma.address.create({
      data: {
        userId,
        type: 'SHIPPING',
        ...payload,
      },
    });
  }

  /**
   * Full-address fingerprint (trimmed, case-insensitive). Used to block and
   * clean duplicate shipping rows for the same buyer.
   */
  private addressFingerprint(parts: {
    line1: string;
    line2?: string | null;
    city: string;
    state: string;
    zip: string;
    country?: string | null;
    contactName?: string | null;
    phone?: string | null;
  }): string {
    const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
    return [
      norm(parts.line1),
      norm(parts.line2),
      norm(parts.city),
      norm(parts.state),
      norm(parts.zip),
      norm(parts.country) || 'in',
      norm(parts.contactName),
      norm(parts.phone),
    ].join('|');
  }

  private normalizeAddressPayload(dto: CreateAddressDto) {
    return {
      line1: dto.line1.trim(),
      line2: dto.line2?.trim() || null,
      city: dto.city.trim(),
      state: dto.state.trim(),
      zip: dto.zip.trim(),
      country: (dto.country ?? 'IN').trim(),
      isDefault: dto.isDefault ?? false,
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
      contactName: dto.contactName?.trim() || null,
      phone: dto.phone?.trim() || null,
    };
  }

  private async findDuplicateAddress(
    userId: string,
    payload: ReturnType<BuyersService['normalizeAddressPayload']>,
    excludeId?: string,
  ) {
    const existing = await this.prisma.address.findMany({
      where: { userId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    const target = this.addressFingerprint(payload);
    return existing.find((row) => this.addressFingerprint(row) === target) ?? null;
  }

  /**
   * Keep one row per full-address fingerprint: prefer isDefault, else oldest.
   * Safe because orders store shipping as a string snapshot, not Address FKs.
   */
  private async cleanupDuplicateAddresses(userId: string) {
    const rows = await this.prisma.address.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    if (rows.length < 2) return;

    const byFingerprint = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = this.addressFingerprint(row);
      const group = byFingerprint.get(key) ?? [];
      group.push(row);
      byFingerprint.set(key, group);
    }

    const deleteIds: string[] = [];
    for (const group of byFingerprint.values()) {
      if (group.length < 2) continue;
      const keep =
        group.find((row) => row.isDefault) ??
        group[0];
      for (const row of group) {
        if (row.id !== keep.id) deleteIds.push(row.id);
      }
    }
    if (deleteIds.length === 0) return;
    await this.prisma.address.deleteMany({
      where: { id: { in: deleteIds }, userId },
    });
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDto) {
    const existing = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
    });
    if (!existing) throw new NotFoundException('Address not found');

    if (dto.isDefault === true) {
      await this.prisma.address.updateMany({
        where: { userId, id: { not: addressId } },
        data: { isDefault: false },
      });
    }

    return this.prisma.address.update({
      where: { id: addressId },
      data: {
        ...(dto.line1 !== undefined ? { line1: dto.line1.trim() } : {}),
        ...(dto.line2 !== undefined ? { line2: dto.line2?.trim() || null } : {}),
        ...(dto.city !== undefined ? { city: dto.city.trim() } : {}),
        ...(dto.state !== undefined ? { state: dto.state.trim() } : {}),
        ...(dto.zip !== undefined ? { zip: dto.zip.trim() } : {}),
        ...(dto.country !== undefined ? { country: dto.country.trim() } : {}),
        ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
        ...(dto.latitude !== undefined ? { latitude: dto.latitude ?? null } : {}),
        ...(dto.longitude !== undefined ? { longitude: dto.longitude ?? null } : {}),
        ...(dto.contactName !== undefined
          ? { contactName: dto.contactName?.trim() || null }
          : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
      },
    });
  }

  async deleteAddress(userId: string, addressId: string) {
    const existing = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
    });
    if (!existing) throw new NotFoundException('Address not found');
    await this.prisma.address.delete({ where: { id: addressId } });
    return { success: true };
  }

  async listFollowing(userId: string) {
    const buyer = await this.requireBuyer(userId);
    const blockedSellerIds = await this.blockedSellerIds(buyer.id);

    const follows = await this.prisma.buyerSellerFollow.findMany({
      where: {
        buyerId: buyer.id,
        ...(blockedSellerIds.length > 0
          ? { sellerId: { notIn: blockedSellerIds } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        seller: {
          select: {
            id: true,
            businessName: true,
            description: true,
            logoUrl: true,
            rating: true,
          },
        },
      },
    });

    const items = await Promise.all(
      follows.map(async (f) => {
        const replacementPercent = await this.ratings.getSellerReplacementPercent(
          f.seller.id,
        );
        return {
          sellerId: f.seller.id,
          businessName: f.seller.businessName,
          description: f.seller.description,
          logoUrl: f.seller.logoUrl,
          overall: f.seller.rating?.overall ?? 5,
          replacementPercent,
          followedAt: f.createdAt,
        };
      }),
    );

    return { items };
  }

  async unfollow(userId: string, sellerId: string) {
    const buyer = await this.requireBuyer(userId);
    await this.prisma.buyerSellerFollow.deleteMany({
      where: { buyerId: buyer.id, sellerId },
    });
    const followerCount = await this.prisma.buyerSellerFollow.count({ where: { sellerId } });
    return { unfollowed: true, sellerId, followerCount };
  }

  /** All verified seller stores for buyer explore (includes stores with no live history). */
  async listDiscoverStores(userId: string) {
    const buyer = await this.requireBuyer(userId);
    const blockedSellerIds = await this.blockedSellerIds(buyer.id);

    const [sellers, follows] = await Promise.all([
      this.prisma.seller.findMany({
        where: {
          status: VerificationStatus.VERIFIED,
          ...(blockedSellerIds.length > 0
            ? { id: { notIn: blockedSellerIds } }
            : {}),
        },
        orderBy: { businessName: 'asc' },
        select: {
          id: true,
          businessName: true,
          logoUrl: true,
          description: true,
        },
      }),
      this.prisma.buyerSellerFollow.findMany({
        where: { buyerId: buyer.id },
        select: { sellerId: true },
      }),
    ]);
    const followingIds = new Set(follows.map((f) => f.sellerId));

    return {
      items: sellers.map((s) => ({
        sellerId: s.id,
        businessName: s.businessName,
        logoUrl: s.logoUrl,
        description: s.description,
        following: followingIds.has(s.id),
      })),
    };
  }

  async followSeller(userId: string, sellerId: string) {
    const buyer = await this.requireBuyer(userId);
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: { id: true, status: true },
    });
    if (!seller) throw new NotFoundException('Seller not found');
    if (seller.status !== VerificationStatus.VERIFIED) {
      throw new BadRequestException('This store is not available to follow yet');
    }
    const blocked = await this.prisma.buyerBlock.findUnique({
      where: { buyerId_sellerId: { buyerId: buyer.id, sellerId: seller.id } },
      select: { id: true },
    });
    if (blocked) {
      throw new BadRequestException('Unblock this store before following');
    }
    await this.prisma.buyerSellerFollow.upsert({
      where: {
        buyerId_sellerId: { buyerId: buyer.id, sellerId: seller.id },
      },
      create: { buyerId: buyer.id, sellerId: seller.id },
      update: {},
    });
    const followerCount = await this.prisma.buyerSellerFollow.count({
      where: { sellerId: seller.id },
    });
    return { followed: true, sellerId: seller.id, followerCount };
  }

  async getSellerPublicProfile(sellerId: string) {
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: {
        id: true,
        businessName: true,
        description: true,
        logoUrl: true,
        bannerUrl: true,
        status: true,
      },
    });
    if (!seller) throw new NotFoundException('Seller not found');
    const publicRating = await this.ratings.getSellerPublic(sellerId);
    return { ...seller, ...publicRating };
  }

  /**
   * Seller channel for buyers: store header + this seller's live streams and
   * non-expired READY replays (same item shapes as `streams/active` and feed archives).
   */
  /**
   * Permanently close the signed-in account. Buyer and seller profile rows stay
   * so order history is not wiped; the login is deactivated and personal details
   * are removed so the same phone and email can register again.
   */
  async deleteAccount(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new NotFoundException('Account not found');
    }
    if (user.roles.includes(Role.ADMIN)) {
      throw new BadRequestException(
        'Admin accounts cannot be deleted from the app',
      );
    }
    const password = await bcrypt.hash(randomUUID(), 10);
    await this.prisma.$transaction([
      this.prisma.userPushDevice.deleteMany({ where: { userId } }),
      this.prisma.address.deleteMany({ where: { userId } }),
      this.prisma.streamComment.updateMany({
        where: { userId, isSeller: false },
        data: { userName: 'Deleted user' },
      }),
      this.prisma.streamBid.updateMany({
        where: { userId },
        data: { userName: 'Deleted user' },
      }),
      this.prisma.vcpApplication.updateMany({
        where: { userId },
        data: {
          firstName: 'Deleted user',
          age: 0,
          mobileWhatsapp: '',
          currentLocation: '',
          instagramId: '',
          instagramProfileLink: '',
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          isActive: false,
          email: `deleted-${userId}@deleted.vybekart.invalid`,
          phone: null,
          name: 'Deleted user',
          firstName: null,
          middleName: null,
          lastName: null,
          gender: null,
          // The column is required, so the real date is replaced with a fixed placeholder.
          birthDate: new Date('1900-01-01'),
          avatarUrl: null,
          password,
        },
      }),
    ]);
    return { success: true };
  }

  async getSellerChannel(userId: string, sellerId: string) {
    const buyer = await this.requireBuyer(userId);
    const blocked = await this.prisma.buyerBlock.findUnique({
      where: { buyerId_sellerId: { buyerId: buyer.id, sellerId } },
      select: { id: true },
    });
    if (blocked) throw new NotFoundException('Store not found');
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: {
        id: true,
        businessName: true,
        description: true,
        logoUrl: true,
        bannerUrl: true,
        status: true,
      },
    });
    if (!seller || seller.status !== VerificationStatus.VERIFIED) {
      throw new NotFoundException('Store not found');
    }

    const now = new Date();
    const [liveStreams, archivedLives, follow, publicRating, followerCount] = await Promise.all([
      this.prisma.stream.findMany({
        where: {
          sellerId,
          isLive: true,
          endedAt: null,
          broadcastStartedAt: { not: null },
        },
        orderBy: { startedAt: 'desc' },
        take: 20,
        select: {
          id: true,
          title: true,
          viewCount: true,
          isLive: true,
          thumbnailUrl: true,
          startedAt: true,
          categoryId: true,
          seller: { select: { id: true, businessName: true, logoUrl: true } },
          streamProducts: {
            orderBy: { sortOrder: 'asc' },
            select: { product: true },
          },
        },
      }),
      this.prisma.stream.findMany({
        where: {
          sellerId,
          isLive: false,
          endedAt: { not: null },
          replayUrl: { not: null },
          replayStatus: StreamReplayStatus.READY,
          visibility: StreamVisibility.PUBLIC,
          ...archiveNotExpiredWhere(now),
        },
        orderBy: { endedAt: 'desc' },
        take: 50,
        select: {
          id: true,
          title: true,
          thumbnailUrl: true,
          endedAt: true,
          replayUrl: true,
          replayDurationSec: true,
          viewCount: true,
          seller: { select: { id: true, businessName: true, logoUrl: true } },
          streamProducts: {
            orderBy: { sortOrder: 'asc' },
            take: 1,
            select: { product: { select: { images: true } } },
          },
        },
      }),
      this.prisma.buyerSellerFollow.findUnique({
        where: { buyerId_sellerId: { buyerId: buyer.id, sellerId } },
        select: { sellerId: true },
      }),
      this.ratings.getSellerPublic(sellerId),
      this.prisma.buyerSellerFollow.count({ where: { sellerId } }),
    ]);

    return {
      seller: {
        id: seller.id,
        businessName: seller.businessName,
        description: seller.description,
        logoUrl: seller.logoUrl,
        bannerUrl: seller.bannerUrl,
        ...publicRating,
      },
      following: !!follow,
      followerCount,
      liveStreams: liveStreams.map((s) => ({
        ...s,
        thumbnailUrl: resolveStreamThumbnail({
          firstProductImages: s.streamProducts?.[0]?.product?.images,
          thumbnailUrl: s.thumbnailUrl,
          sellerLogoUrl: s.seller?.logoUrl,
        }),
      })),
      archivedLives: archivedLives.map((s) => {
        const { streamProducts, ...rest } = s;
        return {
          ...rest,
          thumbnailUrl: resolveStreamThumbnail({
            firstProductImages: streamProducts?.[0]?.product?.images,
            thumbnailUrl: s.thumbnailUrl,
            sellerLogoUrl: s.seller?.logoUrl,
          }),
        };
      }),
    };
  }

  async listBlocks(userId: string) {
    const buyer = await this.requireBuyer(userId);
    const rows = await this.prisma.buyerBlock.findMany({
      where: { buyerId: buyer.id },
      orderBy: { createdAt: 'desc' },
      include: {
        seller: { select: { id: true, businessName: true, logoUrl: true } },
      },
    });
    return {
      items: rows.map((row) => ({
        sellerId: row.seller.id,
        businessName: row.seller.businessName,
        logoUrl: row.seller.logoUrl,
        blockedAt: row.createdAt,
      })),
    };
  }

  async blockSeller(userId: string, sellerId: string) {
    const buyer = await this.requireBuyer(userId);
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: { id: true, status: true },
    });
    if (!seller || seller.status !== VerificationStatus.VERIFIED) {
      throw new NotFoundException('Store not found');
    }
    await this.prisma.$transaction([
      this.prisma.buyerBlock.upsert({
        where: { buyerId_sellerId: { buyerId: buyer.id, sellerId: seller.id } },
        create: { buyerId: buyer.id, sellerId: seller.id },
        update: {},
      }),
      this.prisma.buyerSellerFollow.deleteMany({
        where: { buyerId: buyer.id, sellerId: seller.id },
      }),
    ]);
    return { blocked: true, sellerId: seller.id };
  }

  async unblockSeller(userId: string, sellerId: string) {
    const buyer = await this.requireBuyer(userId);
    await this.prisma.buyerBlock.deleteMany({
      where: { buyerId: buyer.id, sellerId },
    });
    return { blocked: false, sellerId };
  }

  private async blockedSellerIds(buyerId: string) {
    const rows = await this.prisma.buyerBlock.findMany({
      where: { buyerId },
      select: { sellerId: true },
    });
    return rows.map((row) => row.sellerId);
  }
}
