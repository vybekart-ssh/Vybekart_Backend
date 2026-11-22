import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    super();
    // Never wipe Buyer/Seller profile rows from the running API (caused /buyers/* 404s).
    this.$use(async (params, next) => {
      if (
        (params.model === 'Buyer' || params.model === 'Seller') &&
        (params.action === 'delete' || params.action === 'deleteMany')
      ) {
        throw new Error(
          `${params.model} profile deletion is disabled. Soft-deactivate the user (isActive=false) instead.`,
        );
      }
      return next(params);
    });
  }

  async onModuleInit() {
    await this.$connect();
  }
}
