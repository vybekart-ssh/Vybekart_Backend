import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  VcpApplicationStatus,
  VcpAppointmentStatus,
  VerificationStatus,
} from '@prisma/client';
import { AppConfigService } from '../app-config/app-config.service';
import { MailService } from '../mail/mail.service';
import { MAIL_DEFAULTS, sanitizeReplyTo } from '../mail/mail-from';
import { getVybeKartMailBranding } from '../mail/templates/vybekart-email-layout';
import {
  buildVcpAdminNotifyEmail,
  buildVcpApplicantThanksEmail,
  buildVcpAppointmentAdminEmail,
  buildVcpAppointmentCreatorEmail,
  type VcpApplicationMailPayload,
} from '../mail/templates/vcp-email.template';
import { PrismaService } from '../prisma/prisma.service';
import { ApplyVcpDto } from './dto/apply-vcp.dto';
import { BookVcpAppointmentDto } from './dto/book-vcp-appointment.dto';

const DEFAULT_COMPENSATION =
  '₹1,000 - ₹2,000 / live streaming of 20 clothes (Depending on skills)';

@Injectable()
export class VcpService {
  private readonly logger = new Logger(VcpService.name);

  constructor(
    private prisma: PrismaService,
    private appConfig: AppConfigService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  async assertEnabled() {
    if (!(await this.appConfig.isVcpEnabled())) {
      throw new ServiceUnavailableException(
        'Vybekart Creator Program is currently turned off',
      );
    }
  }

  async getStatus(userId: string) {
    const enabled = await this.appConfig.isVcpEnabled();
    const application = enabled
      ? await this.prisma.vcpApplication.findUnique({ where: { userId } })
      : null;
    return {
      enabled,
      expectedCompensation: DEFAULT_COMPENSATION,
      application: application
        ? {
            id: application.id,
            status: application.status,
            firstName: application.firstName,
            createdAt: application.createdAt,
            decidedAt: application.decidedAt,
            rejectionReason: application.rejectionReason,
            adminNote: application.adminNote,
          }
        : null,
    };
  }

  async apply(userId: string, dto: ApplyVcpDto) {
    await this.assertEnabled();

    const existing = await this.prisma.vcpApplication.findUnique({
      where: { userId },
    });
    if (existing && existing.status !== VcpApplicationStatus.REJECTED) {
      throw new BadRequestException(
        existing.status === VcpApplicationStatus.APPROVED
          ? 'You are already an approved creator'
          : 'You already have a pending VCP application',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, phone: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const data = {
      firstName: dto.firstName.trim(),
      age: dto.age,
      mobileWhatsapp: dto.mobileWhatsapp.trim(),
      currentLocation: dto.currentLocation.trim(),
      instagramId: dto.instagramId.trim().replace(/^@/, ''),
      instagramProfileLink: dto.instagramProfileLink.trim(),
      brandCollaborationsBefore: dto.brandCollaborationsBefore,
      comfortableTryingOutfits: dto.comfortableTryingOutfits,
      comfortableHostingLive: dto.comfortableHostingLive,
      availableVisitStore: dto.availableVisitStore,
      expectedCompensation: DEFAULT_COMPENSATION,
      status: VcpApplicationStatus.PENDING,
      adminNote: null,
      rejectionReason: null,
      decidedAt: null,
      decidedByAdminId: null,
    };

    const application = existing
      ? await this.prisma.vcpApplication.update({
          where: { id: existing.id },
          data,
        })
      : await this.prisma.vcpApplication.create({
          data: { userId, ...data },
        });

    const payload: VcpApplicationMailPayload = {
      ...data,
      applicantEmail: user.email,
      applicantName: user.name,
    };

    void this.notifyApplicationEmails(payload).catch((err) =>
      this.logger.warn(`VCP application email failed: ${String(err)}`),
    );

    return {
      success: true,
      message:
        'Thank you for your interest in partnering with Vybekart! Our team will review your application and contact shortlisted creators. Just Vybe It!',
      application: {
        id: application.id,
        status: application.status,
        createdAt: application.createdAt,
      },
    };
  }

  private async notifyApplicationEmails(payload: VcpApplicationMailPayload) {
    const branding = getVybeKartMailBranding(this.config);
    const adminMail = buildVcpAdminNotifyEmail(payload, branding);
    const thanks = buildVcpApplicantThanksEmail(payload, branding);

    const contactTo =
      this.config.get<string>('CONTACT_EMAIL')?.trim() || MAIL_DEFAULTS.contact;
    const recordsTo = this.mail.recordsEmail();
    const notifyExtra =
      this.config.get<string>('VCP_NOTIFY_EMAIL')?.trim() ||
      this.config.get<string>('SELLER_REGISTRATION_NOTIFY_EMAIL')?.trim() ||
      '';

    const adminRecipients = Array.from(
      new Set(
        [contactTo, recordsTo, notifyExtra].filter((v) => !!v && v.includes('@')),
      ),
    );

    await this.mail.send({
      from: this.mail.opsFrom(),
      to: adminRecipients,
      subject: adminMail.subject,
      html: adminMail.html,
      text: adminMail.text,
      replyTo: sanitizeReplyTo(payload.applicantEmail),
    });

    if (payload.applicantEmail) {
      await this.mail.sendToBuyer(payload.applicantEmail, {
        subject: thanks.subject,
        html: thanks.html,
        text: thanks.text,
      });
    }
  }

  async listApplications(opts: {
    status?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const skip = (page - 1) * limit;

    let status: VcpApplicationStatus | undefined;
    if (opts.status?.trim()) {
      const raw = opts.status.trim().toUpperCase();
      if (!Object.values(VcpApplicationStatus).includes(raw as VcpApplicationStatus)) {
        throw new BadRequestException('Invalid status filter');
      }
      status = raw as VcpApplicationStatus;
    }

    const q = opts.q?.trim();
    const where: Prisma.VcpApplicationWhereInput = {
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { firstName: { contains: q, mode: 'insensitive' } },
              { mobileWhatsapp: { contains: q, mode: 'insensitive' } },
              { instagramId: { contains: q, mode: 'insensitive' } },
              { currentLocation: { contains: q, mode: 'insensitive' } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.vcpApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: {
            select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
          },
        },
      }),
      this.prisma.vcpApplication.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getApplication(id: string) {
    const row = await this.prisma.vcpApplication.findUnique({
      where: { id },
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
        },
        appointments: {
          orderBy: { scheduledAt: 'desc' },
          take: 20,
          include: {
            seller: { select: { id: true, businessName: true } },
          },
        },
      },
    });
    if (!row) throw new NotFoundException('Application not found');
    return {
      ...row,
      expectedCompensation: row.expectedCompensation.replace(
        'live streaming of 10 clothes',
        'live streaming of 20 clothes',
      ),
    };
  }

  async approveApplication(id: string, adminUserId: string, note?: string) {
    const row = await this.prisma.vcpApplication.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Application not found');
    if (row.status === VcpApplicationStatus.APPROVED) {
      return row;
    }
    return this.prisma.vcpApplication.update({
      where: { id },
      data: {
        status: VcpApplicationStatus.APPROVED,
        adminNote: note?.trim() || null,
        rejectionReason: null,
        decidedAt: new Date(),
        decidedByAdminId: adminUserId,
      },
    });
  }

  async rejectApplication(id: string, adminUserId: string, reason?: string) {
    const row = await this.prisma.vcpApplication.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Application not found');
    return this.prisma.vcpApplication.update({
      where: { id },
      data: {
        status: VcpApplicationStatus.REJECTED,
        rejectionReason: reason?.trim() || 'Not shortlisted at this time',
        adminNote: null,
        decidedAt: new Date(),
        decidedByAdminId: adminUserId,
      },
    });
  }

  async listApprovedCreators() {
    await this.assertEnabled();
    const items = await this.prisma.vcpApplication.findMany({
      where: { status: VcpApplicationStatus.APPROVED },
      orderBy: { firstName: 'asc' },
      select: {
        id: true,
        firstName: true,
        age: true,
        currentLocation: true,
        instagramId: true,
        instagramProfileLink: true,
        expectedCompensation: true,
        user: { select: { id: true, avatarUrl: true, name: true } },
      },
    });
    return {
      items: items.map((item) => ({
        ...item,
        expectedCompensation: item.expectedCompensation.replace(
          'live streaming of 10 clothes',
          'live streaming of 20 clothes',
        ),
      })),
    };
  }

  async bookAppointment(userId: string, dto: BookVcpAppointmentDto) {
    await this.assertEnabled();

    const seller = await this.prisma.seller.findUnique({
      where: { userId },
      select: {
        id: true,
        businessName: true,
        status: true,
        user: { select: { email: true, name: true } },
      },
    });
    if (!seller) throw new ForbiddenException('Seller profile not found');
    if (seller.status !== VerificationStatus.VERIFIED) {
      throw new ForbiddenException('Only verified sellers can book creators');
    }

    const application = await this.prisma.vcpApplication.findUnique({
      where: { id: dto.applicationId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!application || application.status !== VcpApplicationStatus.APPROVED) {
      throw new BadRequestException('Creator is not available for booking');
    }

    const scheduledAt = new Date(dto.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() - 60_000) {
      throw new BadRequestException('Please choose a future date/time');
    }

    const appointment = await this.prisma.vcpCreatorAppointment.create({
      data: {
        sellerId: seller.id,
        applicationId: application.id,
        creatorUserId: application.userId,
        scheduledAt,
        location: dto.location?.trim() || null,
        notes: dto.notes?.trim() || null,
        status: VcpAppointmentStatus.PENDING,
      },
    });

    const branding = getVybeKartMailBranding(this.config);
    const mail = buildVcpAppointmentAdminEmail(
      {
        sellerName: seller.businessName,
        creatorName: application.firstName,
        scheduledAt: scheduledAt.toISOString(),
        location: dto.location,
        notes: dto.notes,
      },
      branding,
    );

    const contactTo =
      this.config.get<string>('CONTACT_EMAIL')?.trim() || MAIL_DEFAULTS.contact;
    const recordsTo = this.mail.recordsEmail();
    void this.mail
      .send({
        from: this.mail.opsFrom(),
        to: Array.from(new Set([contactTo, recordsTo])),
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: sanitizeReplyTo(seller.user.email),
      })
      .catch((err) =>
        this.logger.warn(`VCP appointment email failed: ${String(err)}`),
      );

    return { success: true, appointment };
  }

  async listSellerAppointments(userId: string) {
    await this.assertEnabled();
    const seller = await this.prisma.seller.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!seller) throw new ForbiddenException('Seller profile not found');

    const items = await this.prisma.vcpCreatorAppointment.findMany({
      where: { sellerId: seller.id },
      orderBy: { scheduledAt: 'desc' },
      include: {
        application: {
          select: {
            id: true,
            firstName: true,
            instagramId: true,
            mobileWhatsapp: true,
            currentLocation: true,
          },
        },
      },
    });
    return { items };
  }

  /** Appointments for the logged-in buyer (approved creator). */
  async listCreatorAppointments(userId: string) {
    await this.assertEnabled();
    const items = await this.prisma.vcpCreatorAppointment.findMany({
      where: { creatorUserId: userId },
      orderBy: { scheduledAt: 'desc' },
      include: {
        seller: { select: { id: true, businessName: true } },
        application: {
          select: {
            id: true,
            firstName: true,
            status: true,
          },
        },
      },
    });
    return { items };
  }

  async listAdminAppointments(opts: {
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const skip = (page - 1) * limit;

    let status: VcpAppointmentStatus | undefined;
    if (opts.status?.trim()) {
      const raw = opts.status.trim().toUpperCase();
      if (!Object.values(VcpAppointmentStatus).includes(raw as VcpAppointmentStatus)) {
        throw new BadRequestException('Invalid status filter');
      }
      status = raw as VcpAppointmentStatus;
    }

    const where: Prisma.VcpCreatorAppointmentWhereInput = status
      ? { status }
      : {};

    const [items, total] = await Promise.all([
      this.prisma.vcpCreatorAppointment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          seller: { select: { id: true, businessName: true } },
          application: {
            select: {
              id: true,
              firstName: true,
              mobileWhatsapp: true,
              instagramId: true,
              currentLocation: true,
            },
          },
          creatorUser: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
        },
      }),
      this.prisma.vcpCreatorAppointment.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async updateAppointmentStatus(
    id: string,
    adminUserId: string,
    status: VcpAppointmentStatus,
    note?: string,
  ) {
    const row = await this.prisma.vcpCreatorAppointment.findUnique({
      where: { id },
      include: {
        seller: { select: { businessName: true } },
        application: { select: { firstName: true } },
        creatorUser: { select: { email: true, name: true } },
      },
    });
    if (!row) throw new NotFoundException('Appointment not found');

    const updated = await this.prisma.vcpCreatorAppointment.update({
      where: { id },
      data: {
        status,
        adminNote: note?.trim() || row.adminNote,
        decidedAt: new Date(),
        decidedByAdminId: adminUserId,
      },
    });

    if (
      status === VcpAppointmentStatus.CONFIRMED ||
      status === VcpAppointmentStatus.CANCELLED
    ) {
      void this.notifyCreatorAppointmentDecision({
        status,
        creatorEmail: row.creatorUser.email,
        creatorName:
          row.application.firstName || row.creatorUser.name || 'Creator',
        sellerName: row.seller.businessName,
        scheduledAt: row.scheduledAt,
        location: row.location,
        notes: row.notes,
      }).catch((err) =>
        this.logger.warn(
          `VCP creator appointment email failed: ${String(err)}`,
        ),
      );
    }

    return updated;
  }

  private async notifyCreatorAppointmentDecision(input: {
    status: typeof VcpAppointmentStatus.CONFIRMED | typeof VcpAppointmentStatus.CANCELLED;
    creatorEmail: string | null;
    creatorName: string;
    sellerName: string;
    scheduledAt: Date;
    location: string | null;
    notes: string | null;
  }) {
    if (!input.creatorEmail?.includes('@')) return;

    const branding = getVybeKartMailBranding(this.config);
    const scheduledAtLabel = input.scheduledAt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const mail = buildVcpAppointmentCreatorEmail(
      {
        creatorName: input.creatorName,
        creatorEmail: input.creatorEmail,
        sellerName: input.sellerName,
        scheduledAtLabel,
        location: input.location,
        notes: input.notes,
        status: input.status,
      },
      branding,
    );

    await this.mail.sendToBuyer(input.creatorEmail, {
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
  }
}
