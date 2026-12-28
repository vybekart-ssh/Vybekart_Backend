import { Module } from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { ProductDescriptionService } from './product-description.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { AppConfigModule } from '../app-config/app-config.module';

@Module({
  imports: [PrismaModule, AuthModule, AppConfigModule],
  controllers: [ProductsController],
  providers: [ProductsService, ProductDescriptionService],
})
export class ProductsModule {}
