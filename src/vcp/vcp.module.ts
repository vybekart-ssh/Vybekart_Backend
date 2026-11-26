import { Module } from '@nestjs/common';
import { AppConfigModule } from '../app-config/app-config.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { VcpAdminController } from './vcp-admin.controller';
import { VcpController } from './vcp.controller';
import { VcpService } from './vcp.service';

@Module({
  imports: [PrismaModule, AppConfigModule, AuthModule],
  controllers: [VcpController, VcpAdminController],
  providers: [VcpService],
  exports: [VcpService],
})
export class VcpModule {}