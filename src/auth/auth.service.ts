import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import * as bcrypt from 'bcrypt';
import { randomUUID, randomInt } from 'crypto';
import { Logger } from '@nestjs/common';
import {
  LoginDto,
  RegisterBuyerDto,
  RegisterSellerDto,
  RefreshTokenDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyResetPasswordDto,
  CheckPhoneExistsDto,
  CheckPhonePurpose,
  CheckEmailExistsDto,
  PickupAddressDto,
} from './dto/auth.dto';
import { SendOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { Role, VerificationStatus } from '@prisma/client';
import { SellerRegistrationNotifierService } from './seller-registration-notifier.service';
import { Fast2SmsService } from '../notifications/fast2sms.service';
import { MailService } from '../mail/mail.service';
import { getVybeKartMailBranding } from '../mail/templates/vybekart-email-layout';
import { buildWelcomeEmail } from '../mail/templates/welcome-email.template';
import { formatBirthDate, parseBirthDate } from '../common/utils/birth-date.util';
import { OtpSmsLimiterService } from './otp-sms-limiter.service';

/** Keep refresh sessions aligned with JWT_REFRESH_EXPIRES_IN (default 365d). */
const REFRESH_TTL_SECONDS = 365 * 24 * 60 * 60;
const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const OTP_LENGTH = 6;
/** Accepted instead of a real OTP only when OTP_ENV=testing (QA / before DLT go-live). */
const TEST_OTP_BYPASS_CODE = '796300';

/** Multi-line address aligned with registration pickup fields. */
function formatPickupAsBusinessAddress(p: PickupAddressDto): string {
  const lines = [
    p.line1.trim(),
    p.line2?.trim(),
    `${p.city.trim()}, ${p.state.trim()} ${p.zip.trim()}`,
    'IN',
  ].filter((x): x is string => !!x && x.length > 0);
  return lines.join('\n');
}

/** Naive split of a legacy full-name string into parts (used as a fallback only). */
function splitLegacyName(name: string): {
  firstName: string;
  middleName: string | null;
  lastName: string | null;
} {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', middleName: null, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], middleName: null, lastName: null };
  const firstName = parts[0];
  const lastName = parts[parts.length - 1];
  const middleName = parts.length >= 3 ? parts.slice(1, -1).join(' ') : null;
  return { firstName, middleName, lastName };
}

/** Resolves first/middle/last name from structured fields, falling back to legacy `name` if needed. */
function resolveNameParts(dto: {
  name?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
}): { firstName: string; middleName: string | null; lastName: string } {
  const legacy = splitLegacyName(dto.name ?? '');
  return {
    firstName: dto.firstName?.trim() || legacy.firstName,
    middleName: dto.middleName?.trim() || legacy.middleName,
    lastName: dto.lastName?.trim() || legacy.lastName || '',
  };
}

/** Composes the display `name` from structured parts, falling back to legacy `name`. */
function displayName(dto: {
  name?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
}): string {
  return (
    [dto.firstName, dto.middleName, dto.lastName]
      .filter(Boolean)
      .join(' ')
      .trim() || (dto.name ?? '').trim()
  );
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  private otpEnv(): 'testing' | 'production' {
    const raw = (this.config.get<string>('OTP_ENV') ?? '').trim();
    if (raw === 'production') return 'production';
    if (raw === 'testing') return 'testing';
    // Not set: a production server must never fall back to test mode (test OTP code + no SMS).
    return this.config.get<string>('NODE_ENV') === 'production' ? 'production' : 'testing';
  }

  /** Fixed test OTP, accepted only when OTP_ENV=testing (never in production OTP mode). */
  private isTestOtpBypass(code: string, identifier: string): boolean {
    if (this.otpEnv() !== 'testing' || code !== TEST_OTP_BYPASS_CODE) return false;
    this.logger.warn(`OTP test code used (OTP_ENV=testing) for=${this.maskIdentifier(identifier)}`);
    return true;
  }

  onModuleInit() {
    if (this.otpEnv() === 'testing' && this.config.get<string>('NODE_ENV') === 'production') {
      this.logger.warn(
        'OTP_ENV=testing on a production server: OTP SMS is NOT sent and the fixed test OTP is accepted. ' +
          'Set OTP_ENV=production on Render before real users sign in.',
      );
    }
  }

  private isOtpProd(): boolean {
    return this.otpEnv() === 'production';
  }

  private maskIdentifier(id: string): string {
    const s = (id ?? '').trim();
    if (!s) return '';
    if (s.includes('@')) {
      const [u, d] = s.split('@');
      const user = u ? `${u.slice(0, 2)}***${u.slice(-1)}` : '***';
      return `${user}@${d}`;
    }
    // Phone: keep last 3-4 digits.
    const digits = s.replace(/[^\d+]/g, '');
    const last = digits.replace(/^\+/, '').slice(-4);
    return `+**...${last}`;
  }

  private otpPurpose(
    purpose?: 'LOGIN' | 'BUYER_SIGNUP' | 'SELLER_SIGNUP' | 'FORGOT_PASSWORD',
  ): 'LOGIN' | 'BUYER_SIGNUP' | 'SELLER_SIGNUP' | 'FORGOT_PASSWORD' {
    return purpose ?? 'LOGIN';
  }

  private isDltSmsRoute(): boolean {
    return (this.config.get<string>('FAST2SMS_ROUTE') ?? 'q').trim() === 'dlt';
  }

  private dltMessageIdForPurpose(
    purpose: 'LOGIN' | 'BUYER_SIGNUP' | 'SELLER_SIGNUP' | 'FORGOT_PASSWORD',
  ): string | undefined {
    const envKey =
      purpose === 'FORGOT_PASSWORD'
        ? 'FAST2SMS_DLT_MSG_ID_FORGOT_PASSWORD'
        : purpose === 'SELLER_SIGNUP'
          ? 'FAST2SMS_DLT_MSG_ID_SELLER_SIGNUP'
          : purpose === 'BUYER_SIGNUP'
            ? 'FAST2SMS_DLT_MSG_ID_BUYER_SIGNUP'
            : 'FAST2SMS_DLT_MSG_ID_LOGIN';
    return this.config.get<string>(envKey)?.trim() || undefined;
  }

  /** Non-DLT dev/testing route — free-form SMS with optional SMS Retriever hash. */
  private buildOtpSmsMessage(params: {
    purpose?: 'LOGIN' | 'BUYER_SIGNUP' | 'SELLER_SIGNUP' | 'FORGOT_PASSWORD';
    code: string;
  }): string {
    const ttlMin = Math.round(OTP_TTL_SECONDS / 60);
    const brand = 'Vybekart';
    const purpose = this.otpPurpose(params.purpose);

    const line1 =
      purpose === 'FORGOT_PASSWORD'
        ? `Your ${brand} password reset OTP is ${params.code}.`
        : purpose === 'SELLER_SIGNUP'
          ? `Welcome to ${brand} Seller Partner. Your OTP is ${params.code}.`
          : purpose === 'BUYER_SIGNUP'
            ? `Welcome to ${brand}. Your Buyer signup OTP is ${params.code}. Valid for ${ttlMin} minutes. Do not share.`
            : `Your ${brand} login OTP is ${params.code}.`;

    const base =
      purpose === 'BUYER_SIGNUP'
        ? line1
        : `${line1} Valid for ${ttlMin} minutes. Do not share this code with anyone.`;

    const appHash = (this.config.get<string>('ANDROID_SMS_APP_HASH') ?? '').trim();
    if (appHash) {
      return `<#> ${base}\n${appHash}`;
    }
    return base;
  }

  private dispatchOtpSms(params: {
    phone: string;
    purpose?: 'LOGIN' | 'BUYER_SIGNUP' | 'SELLER_SIGNUP' | 'FORGOT_PASSWORD';
    code: string;
    logLabel: string;
  }): void {
    const purpose = this.otpPurpose(params.purpose);

    if (this.isDltSmsRoute()) {
      const messageId = this.dltMessageIdForPurpose(purpose);
      if (!messageId) {
        this.logger.warn(
          `DLT message_id missing for purpose=${purpose} — ${params.logLabel} SMS skipped`,
        );
        return;
      }
      void this.fast2sms
        .sendDltSms({
          toPhone: params.phone,
          messageId,
          variablesValues: params.code,
        })
        .catch((err) =>
          this.logger.warn(`Fast2SMS DLT send failed (${params.logLabel}): ${String(err)}`),
        );
      return;
    }

    const message = this.buildOtpSmsMessage({ purpose, code: params.code });
    void this.fast2sms
      .sendTextSms({ toPhone: params.phone, message })
      .catch((err) =>
        this.logger.warn(`Fast2SMS send failed (${params.logLabel}): ${String(err)}`),
      );
  }

  private hasRole(user: { roles: Role[] }, role: Role) {
    return Array.isArray(user.roles) && user.roles.includes(role);
  }

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private redis: RedisService,
    private sellerRegistrationNotifier: SellerRegistrationNotifierService,
    private fast2sms: Fast2SmsService,
    private mail: MailService,
    private otpSmsLimiter: OtpSmsLimiterService,
  ) {}

  /** Fire-and-forget welcome email; never throws to the caller. */
  private sendWelcomeEmail(params: {
    email: string;
    firstName: string;
    role: 'buyer' | 'seller';
  }): void {
    const branding = getVybeKartMailBranding(this.config);
    const { subject, html, text } = buildWelcomeEmail({
      firstName: params.firstName,
      role: params.role,
      recipientEmail: params.email,
      branding,
    });
    void this.mail
      .sendTransactional(params.email, { subject, html, text })
      .catch((err) =>
        this.logger.warn(`Welcome email failed (${params.role}): ${String(err)}`),
      );
  }

  private authUserResponse(user: {
    id: string;
    email: string;
    name: string;
    firstName?: string | null;
    lastName?: string | null;
    gender?: string | null;
    birthDate?: Date | null;
    roles: Role[];
    sellerProfile: { id: string; status: VerificationStatus } | null;
    buyerProfile: { id: string } | null;
  }) {
    const hasSellerRole = this.hasRole(user, Role.SELLER);
    const hasBuyerRole = this.hasRole(user, Role.BUYER);

    // Defensive: don't let stray profile rows drive role-based UI/behavior.
    if (!hasSellerRole && user.sellerProfile) {
      this.logger.warn(
        `User ${user.id} has sellerProfile but is missing SELLER role; hiding sellerProfileId in auth response.`,
      );
    }
    if (!hasBuyerRole && user.buyerProfile) {
      this.logger.warn(
        `User ${user.id} has buyerProfile but is missing BUYER role; hiding buyerProfileId in auth response.`,
      );
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      gender: user.gender ?? null,
      birthDate: formatBirthDate(user.birthDate),
      roles: user.roles,
      sellerProfileId: hasSellerRole ? user.sellerProfile?.id ?? null : null,
      buyerProfileId: hasBuyerRole ? user.buyerProfile?.id ?? null : null,
      sellerVerificationStatus:
        hasSellerRole && user.sellerProfile
          ? user.sellerProfile.status
          : null,
    };
  }

  async login(loginDto: LoginDto) {
    const { email, phone, password } = loginDto;
    if (!email && !phone) {
      throw new BadRequestException('Either email or phone is required');
    }

    const user = await this.prisma.user.findFirst({
      where: email
        ? {
            email: { equals: email.trim(), mode: 'insensitive' },
          }
        : { phone: phone! },
      include: { sellerProfile: true, buyerProfile: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Please check your login credentials');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Please check your login credentials');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      roles: user.roles,
    };

    const accessToken = this.jwtService.sign(payload);
    const refreshSecret = this.config.get<string>('JWT_REFRESH_SECRET');
    const refreshExpires = this.config.get<string>(
      'JWT_REFRESH_EXPIRES_IN',
      '365d',
    );
    let refreshToken: string | undefined;

    if (refreshSecret) {
      const jti = randomUUID();
      refreshToken = this.jwtService.sign({ ...payload, jti }, {
        secret: refreshSecret,
        expiresIn: refreshExpires,
      } as JwtSignOptions);
      const key = this.redis.refreshTokenKey(jti);
      await this.redis.set(key, user.id, REFRESH_TTL_SECONDS);
    }

    return {
      access_token: accessToken,
      ...(refreshToken && { refresh_token: refreshToken }),
      user: this.authUserResponse(user),
    };
  }

  async refresh(dto: RefreshTokenDto) {
    const refreshSecret = this.config.get<string>('JWT_REFRESH_SECRET');
    if (!refreshSecret) {
      throw new UnauthorizedException('Refresh tokens are not configured');
    }
    try {
      const decoded = this.jwtService.verify<{
        sub: string;
        jti: string;
        email: string;
        roles: Role[];
      }>(dto.refresh_token, { secret: refreshSecret });
      const key = this.redis.refreshTokenKey(decoded.jti);
      const stored = await this.redis.get(key);
      if (!stored || stored !== decoded.sub) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
      const user = await this.prisma.user.findUnique({
        where: { id: decoded.sub },
        include: { sellerProfile: true, buyerProfile: true },
      });
      if (!user || !user.isActive) {
        throw new UnauthorizedException('User not found');
      }
      const payload = { sub: user.id, email: user.email, roles: user.roles };
      const accessToken = this.jwtService.sign(payload);

      // Rotate refresh token + slide Redis TTL so sessions stay alive while the app is used.
      const refreshExpires = this.config.get<string>(
        'JWT_REFRESH_EXPIRES_IN',
        '365d',
      );
      const jti = randomUUID();
      const refreshToken = this.jwtService.sign(
        { ...payload, jti },
        {
          secret: refreshSecret,
          expiresIn: refreshExpires,
        } as JwtSignOptions,
      );
      await this.redis.del(key);
      await this.redis.set(
        this.redis.refreshTokenKey(jti),
        user.id,
        REFRESH_TTL_SECONDS,
      );

      return {
        access_token: accessToken,
        refresh_token: refreshToken,
        user: this.authUserResponse(user),
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  /** Send OTP to email or phone. At least one of email/phone required. */
  async sendOtp(dto: SendOtpDto): Promise<{ message: string }> {
    const { email, phone } = dto;
    if (!email && !phone) {
      throw new BadRequestException('Either email or phone is required');
    }
    const identifier = email ?? phone!;
    // Real SMS only: per-number cooldown + hourly / daily caps (stops SMS flooding).
    if (this.isOtpProd() && phone) {
      await this.otpSmsLimiter.assertAllowed(phone, this.maskIdentifier(phone));
    }
    const code = randomInt(
      10 ** (OTP_LENGTH - 1),
      10 ** OTP_LENGTH - 1,
    ).toString();
    const key = this.redis.otpKey(identifier);
    await this.redis.set(key, code, OTP_TTL_SECONDS);

    // Log OTP in all envs (per requirement). Keep identifier masked.
    this.logger.log(
      `OTP generated env=${this.otpEnv()} for=${this.maskIdentifier(identifier)} code=${code} ttlSeconds=${OTP_TTL_SECONDS}`,
    );

    if (this.isOtpProd() && phone) {
      this.dispatchOtpSms({
        phone,
        purpose: dto.purpose,
        code,
        logLabel: 'otp/send',
      });
    }

    return { message: 'OTP sent successfully' };
  }

  /**
   * Verify OTP. Returns tokens + user if existing user; returns { isNewUser: true, email?, phone? } if new.
   * OTP_ENV=testing only: the fixed test code (TEST_OTP_BYPASS_CODE) skips OTP verification.
   */
  async verifyOtp(dto: VerifyOtpDto) {
    const { email, phone, code: rawCode } = dto;
    const code = rawCode?.trim() ?? '';
    if (!email && !phone) {
      throw new BadRequestException('Either email or phone is required');
    }
    const identifier = (email ?? phone ?? '').trim();
    if (!identifier) {
      throw new BadRequestException('Either email or phone is required');
    }
    const isTempBypass = this.isTestOtpBypass(code, identifier);
    if (!isTempBypass) {
      const key = this.redis.otpKey(identifier);
      const stored = await this.redis.get(key);
      if (!stored || stored !== code) {
        // Avoid logging stored OTP; keep minimal diagnostic info.
        this.logger.warn(
          `OTP verify failed env=${this.otpEnv()} for=${this.maskIdentifier(identifier)} key=${key}`,
        );
        throw new UnauthorizedException('Invalid or expired OTP');
      }
      await this.redis.del(key);
    }

    const user = await this.prisma.user.findFirst({
      where: email
        ? {
            email: { equals: email.trim(), mode: 'insensitive' },
          }
        : { phone: phone! },
      include: { sellerProfile: true, buyerProfile: true },
    });

    if (user) {
      const payload = { sub: user.id, email: user.email, roles: user.roles };
      const accessToken = this.jwtService.sign(payload);
      const refreshSecret = this.config.get<string>('JWT_REFRESH_SECRET');
      const refreshExpires = this.config.get<string>(
        'JWT_REFRESH_EXPIRES_IN',
        '365d',
      );
      let refreshToken: string | undefined;
      if (refreshSecret) {
        const jti = randomUUID();
        refreshToken = this.jwtService.sign({ ...payload, jti }, {
          secret: refreshSecret,
          expiresIn: refreshExpires,
        } as JwtSignOptions);
        await this.redis.set(
          this.redis.refreshTokenKey(jti),
          user.id,
          REFRESH_TTL_SECONDS,
        );
      }
      return {
        access_token: accessToken,
        ...(refreshToken && { refresh_token: refreshToken }),
        user: this.authUserResponse(user),
      };
    }

    return {
      isNewUser: true,
      ...(email && { email }),
      ...(phone && { phone }),
    };
  }

  async registerSeller(dto: RegisterSellerDto) {
    const phone = dto.phone?.trim();
    if (!phone) {
      throw new BadRequestException('Phone number is required for registration');
    }
    const email = dto.email.trim();

    const existingByPhone = await this.prisma.user.findUnique({
      where: { phone },
    });
    const existingByEmail = await this.prisma.user.findUnique({
      where: { email },
    });

    // If phone exists, email must match. If email exists but phone doesn't, reject.
    if (existingByPhone) {
      if (existingByPhone.email !== email) {
        throw new ConflictException(
          'This phone number is already registered with a different email. Sign in with the email linked to this number, or use the correct email.',
        );
      }
    } else if (existingByEmail) {
      throw new ConflictException(
        'This email is already registered. Sign in or use a different email.',
      );
    }

    const categories = await this.prisma.category.findMany({
      where: { id: { in: dto.categoryIds } },
    });
    if (categories.length !== dto.categoryIds.length) {
      throw new BadRequestException('One or more category IDs are invalid');
    }

    const primaryCategoryId = dto.categoryIds[0];
    const businessAddressFromPickup = formatPickupAsBusinessAddress(
      dto.pickupAddress,
    );
    const bankAccount = dto.bankAccount.trim();
    const ifscCode = dto.ifscCode.trim().toUpperCase();
    const bankName = dto.bankName.trim();
    const accountHolderName = dto.accountHolderName.trim();
    const accountType = dto.accountType.trim();

    const birthDate = parseBirthDate(dto.birthDate);
    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const nameParts = resolveNameParts(dto);
    const fullName = displayName(dto);

    try {
      await this.prisma.$transaction(async (tx) => {
        const user = existingByPhone
          ? await tx.user.update({
              where: { id: existingByPhone.id },
              data: {
                password: hashedPassword,
                name: fullName,
                firstName: nameParts.firstName || null,
                middleName: nameParts.middleName,
                lastName: nameParts.lastName || null,
                gender: dto.gender ?? null,
                birthDate,
                roles: {
                  // Union roles so the same phone can be both buyer + seller.
                  set: Array.from(
                    new Set([...(existingByPhone.roles ?? []), Role.SELLER]),
                  ),
                },
              },
            })
          : await tx.user.create({
              data: {
                email,
                password: hashedPassword,
                name: fullName,
                firstName: nameParts.firstName || null,
                middleName: nameParts.middleName,
                lastName: nameParts.lastName || null,
                gender: dto.gender ?? null,
                birthDate,
                phone,
                roles: [Role.SELLER],
              },
            });

        // Create seller profile if missing; otherwise update.
        const existingSeller = await tx.seller.findUnique({
          where: { userId: user.id },
        });
        const seller = existingSeller
          ? await tx.seller.update({
              where: { id: existingSeller.id },
              data: {
                businessName: dto.businessName,
                description: dto.description ?? null,
                gstNumber: dto.gstNumber ?? null,
                bankName,
                accountHolderName,
                accountType,
                bankAccount,
                ifscCode,
                status: VerificationStatus.PENDING,
                rejectionReason: null,
                primaryCategoryId,
                businessAddress: businessAddressFromPickup,
              },
            })
          : await tx.seller.create({
              data: {
                userId: user.id,
                businessName: dto.businessName,
                description: dto.description ?? null,
                gstNumber: dto.gstNumber ?? null,
                bankName,
                accountHolderName,
                accountType,
                bankAccount,
                ifscCode,
                status: VerificationStatus.PENDING,
                primaryCategoryId,
                businessAddress: businessAddressFromPickup,
              },
            });

        await tx.sellerRating.upsert({
          where: { sellerId: seller.id },
          create: { sellerId: seller.id },
          update: {},
        });

        // Ensure only one default PICKUP address.
        await tx.address.updateMany({
          where: { userId: user.id, type: 'PICKUP' },
          data: { isDefault: false },
        });
        await tx.address.create({
          data: {
            userId: user.id,
            type: 'PICKUP',
            isDefault: true,
            line1: dto.pickupAddress.line1.trim(),
            line2: dto.pickupAddress.line2?.trim() ?? null,
            city: dto.pickupAddress.city.trim(),
            state: dto.pickupAddress.state.trim(),
            zip: dto.pickupAddress.zip.trim(),
            country: 'IN',
          },
        });

        await tx.sellerCategory.deleteMany({
          where: { sellerId: seller.id },
        });
        await tx.sellerCategory.createMany({
          data: dto.categoryIds.map((categoryId) => ({
            sellerId: seller.id,
            categoryId,
          })),
        });
      });

      const categoryNames = categories.map((c) => c.name);
      void this.sellerRegistrationNotifier
        .notifyNewSellerApplication(dto, categoryNames)
        .catch((err) =>
          this.logger.warn(`Seller registration notify failed: ${String(err)}`),
        );

      this.sendWelcomeEmail({
        email,
        firstName: nameParts.firstName || fullName || 'there',
        role: 'seller',
      });

      return this.login({ email: dto.email, password: dto.password });
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof BadRequestException
      )
        throw error;
      throw new ConflictException('Registration failed, please try again.');
    }
  }

  async registerBuyer(dto: RegisterBuyerDto) {
    if (!dto.phone) {
      throw new BadRequestException('Phone number is required for registration');
    }

    const phone = dto.phone.trim();
    const email = dto.email.trim();

    const existingByPhone = await this.prisma.user.findUnique({
      where: { phone },
    });
    const existingByEmail = await this.prisma.user.findUnique({
      where: { email },
    });

    // If phone exists, email must match. If email exists but phone doesn't, reject.
    if (existingByPhone) {
      if (existingByPhone.email !== email) {
        throw new ConflictException(
          'This phone number is already registered with a different email. Sign in with the email linked to this number, or use the correct email.',
        );
      }
    } else if (existingByEmail) {
      throw new ConflictException(
        'This email is already registered. Sign in or use a different email.',
      );
    }

    const birthDate = parseBirthDate(dto.birthDate);
    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const nameParts = resolveNameParts(dto);
    const fullName = displayName(dto);

    // Transaction: Create User + Buyer Profile
    try {
      await this.prisma.$transaction(async (prisma) => {
        // 1. Create User
        const user = existingByPhone
          ? await prisma.user.update({
              where: { id: existingByPhone.id },
              data: {
                password: hashedPassword,
                name: fullName,
                firstName: nameParts.firstName || null,
                middleName: nameParts.middleName,
                lastName: nameParts.lastName || null,
                gender: dto.gender ?? null,
                birthDate,
                roles: {
                  // Union roles so the same phone can be both buyer + seller.
                  set: Array.from(
                    new Set([...(existingByPhone.roles ?? []), Role.BUYER]),
                  ),
                },
              },
            })
          : await prisma.user.create({
              data: {
                email,
                password: hashedPassword,
                name: fullName,
                firstName: nameParts.firstName || null,
                middleName: nameParts.middleName,
                lastName: nameParts.lastName || null,
                gender: dto.gender ?? null,
                birthDate,
                phone,
                roles: [Role.BUYER], // Assign BUYER role
              },
            });

        // Create buyer profile if missing; otherwise keep.
        const existingBuyer = await prisma.buyer.findUnique({
          where: { userId: user.id },
        });
        const buyer = existingBuyer
          ? existingBuyer
          : await prisma.buyer.create({
              data: {
                userId: user.id,
              },
            });

        await prisma.buyerRating.upsert({
          where: { buyerId: buyer.id },
          create: { buyerId: buyer.id },
          update: {},
        });

        return { user, buyer };
      });

      this.sendWelcomeEmail({
        email,
        firstName: nameParts.firstName || fullName || 'there',
        role: 'buyer',
      });

      // Login immediately
      return this.login({
        email,
        password: dto.password,
      });
    } catch {
      throw new ConflictException('Registration failed, please try again.');
    }
  }

  /** Send OTP to phone for password reset. */
  async forgotPassword(dto: ForgotPasswordDto) {
    const phone = dto.phone.trim();
    const user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user || !user.isActive) {
      throw new BadRequestException(
        'No account found with this mobile number',
      );
    }
    if (this.isOtpProd()) {
      await this.otpSmsLimiter.assertAllowed(phone, this.maskIdentifier(phone));
    }
    const code = randomInt(
      10 ** (OTP_LENGTH - 1),
      10 ** OTP_LENGTH - 1,
    ).toString();
    const key = this.redis.otpKey(`reset:${phone}`);
    await this.redis.set(key, code, OTP_TTL_SECONDS);
    this.logger.log(
      `OTP generated env=${this.otpEnv()} for=${this.maskIdentifier(phone)} code=${code} ttlSeconds=${OTP_TTL_SECONDS} purpose=FORGOT_PASSWORD`,
    );

    if (this.isOtpProd()) {
      this.dispatchOtpSms({
        phone,
        purpose: 'FORGOT_PASSWORD',
        code,
        logLabel: 'forgot-password',
      });
    }
    return { message: 'OTP sent to your mobile number' };
  }

  /** Verify OTP and set new password. */
  async resetPassword(dto: ResetPasswordDto) {
    const { phone, code, newPassword } = dto;
    const key = this.redis.otpKey(`reset:${phone}`);
    const trimmed = code.trim();
    const isTempBypass = this.isTestOtpBypass(trimmed, phone);
    if (!isTempBypass) {
      const stored = await this.redis.get(key);
      if (!stored || stored !== trimmed) {
        throw new UnauthorizedException('Invalid or expired OTP');
      }
    }
    const user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user || !user.isActive) {
      throw new BadRequestException('No account found with this mobile number');
    }
    // Prevent password reuse: ensure the new password is not the same as the current password.
    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      throw new BadRequestException(
        'New password must be different from your previous password',
      );
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });
    // Delete OTP only after password update succeeds so user can retry if password validation fails.
    await this.redis.del(key);
    return { message: 'Password reset successfully' };
  }

  /** Verify OTP for password reset (forgot-password flow). */
  async verifyResetPasswordOtp(dto: VerifyResetPasswordDto) {
    const { phone, code } = dto;
    const key = this.redis.otpKey(`reset:${phone}`);
    const trimmed = code.trim();
    const isTempBypass = this.isTestOtpBypass(trimmed, phone);
    if (!isTempBypass) {
      const stored = await this.redis.get(key);
      if (!stored || stored !== trimmed) {
        throw new UnauthorizedException('Invalid or expired OTP');
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { phone },
      include: { sellerProfile: true },
    });
    if (!user || !user.isActive) {
      throw new BadRequestException(
        'No account found with this mobile number',
      );
    }

    // Do NOT delete OTP here; resetPassword will delete it once the password is updated.
    return { isSeller: user.sellerProfile != null };
  }

  /** Check if a phone already exists in DB (to avoid wasting OTP SMS). */
  async checkPhoneExists(
    dto: CheckPhoneExistsDto,
  ): Promise<
    { exists: boolean } | { hasBuyer: boolean; hasSeller: boolean }
  > {
    const phone = dto.phone.trim();
    const user = await this.prisma.user.findUnique({
      where: { phone },
      include: { sellerProfile: true, buyerProfile: true },
    });

    if (dto.purpose === CheckPhonePurpose.BUYER_REGISTER) {
      return { exists: !!user?.buyerProfile };
    }
    if (dto.purpose === CheckPhonePurpose.SELLER_REGISTER) {
      // Block only when a seller profile already exists — buyers can upgrade to seller.
      return { exists: !!user?.sellerProfile };
    }
    return { hasBuyer: !!user?.buyerProfile, hasSeller: !!user?.sellerProfile };
  }

  /** Check if an email already exists (case-insensitive). */
  async checkEmailExists(dto: CheckEmailExistsDto): Promise<{ exists: boolean }> {
    const email = dto.email.trim();
    const phone = dto.phone?.trim();

    // Seller signup: catch phone↔email mismatch before the long onboarding flow.
    if (phone) {
      const byPhone = await this.prisma.user.findUnique({
        where: { phone },
        select: { id: true, email: true },
      });
      if (byPhone && byPhone.email.toLowerCase() !== email.toLowerCase()) {
        throw new ConflictException(
          'This phone number is already registered with a different email. Sign in with the email linked to this number, or use the correct email.',
        );
      }
      // Same phone + same email — existing buyer upgrading to seller.
      if (byPhone && byPhone.email.toLowerCase() === email.toLowerCase()) {
        return { exists: false };
      }
    }

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    return { exists: !!user };
  }

  async registerPushDevice(
    userId: string,
    token: string,
    platform?: string,
  ): Promise<{ ok: boolean }> {
    const t = token.trim();
    const plat = (platform?.trim() || 'android').slice(0, 32);
    await this.prisma.$transaction(async (tx) => {
      await tx.userPushDevice.deleteMany({
        where: { fcmToken: t, userId: { not: userId } },
      });
      await tx.userPushDevice.upsert({
        where: { fcmToken: t },
        create: { userId, fcmToken: t, platform: plat },
        update: { userId, platform: plat },
      });
    });
    return { ok: true };
  }
}
