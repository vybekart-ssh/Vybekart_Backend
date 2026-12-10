import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ProductStatus, Prisma } from '@prisma/client';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfigService } from '../app-config/app-config.service';
import { validateAndNormalizeSellerVariants } from './product-variants.util';
import {
  PaginationQueryDto,
  PaginatedResult,
} from '../common/dto/pagination-query.dto';
import { MyListingsQueryDto } from './dto/my-listings-query.dto';
import { normalizeTextileFields } from '../material-types/material-catalog';

@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    private appConfig: AppConfigService,
  ) {}

  async create(createProductDto: CreateProductDto, sellerId: string) {
    const seller = await this.prisma.seller.findUnique({
      where: { userId: sellerId },
    });

    if (!seller) {
      throw new ForbiddenException('User is not a registered seller');
    }

    const { variants, categoryAttributes, ...rest } = createProductDto;
    normalizeTextileFields(rest as unknown as Record<string, unknown>);
    const rules = await this.appConfig.getProductGstSlabRules();
    const base = {
      ...rest,
      sellerId: seller.id,
      returnable: true,
      ...(categoryAttributes != null && {
        categoryAttributes: categoryAttributes as Prisma.InputJsonValue,
      }),
    } as Prisma.ProductUncheckedCreateInput;
    if (variants != null) {
      const norm = validateAndNormalizeSellerVariants(variants);
      const gstPercent = this.appConfig.resolveGstPercentForPrice(
        norm.minPrice,
        rules,
      );
      return this.prisma.product.create({
        data: {
          ...base,
          price: norm.minPrice,
          stock: norm.totalStock,
          priceType: 'VARIABLE',
          variants: norm.json,
          gstPercent,
          returnable: true,
        },
      });
    }
    const price = typeof rest.price === 'number' ? rest.price : 0;
    const gstPercent = this.appConfig.resolveGstPercentForPrice(price, rules);
    return this.prisma.product.create({
      data: { ...base, gstPercent, returnable: true },
    });
  }

  async findAll(query: PaginationQueryDto): Promise<PaginatedResult<unknown>> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        include: { seller: { select: { businessName: true } } },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.product.count(),
    ]);
    const totalPages = Math.ceil(total / limit);
    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  async findOne(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async update(id: string, updateProductDto: UpdateProductDto, userId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });

    if (!product) throw new NotFoundException('Product not found');

    // Check ownership
    if (product.seller.userId !== userId) {
      throw new ForbiddenException('You can only update your own products');
    }

    const dto = updateProductDto as UpdateProductDto & {
      variants?: Record<string, unknown>;
      categoryAttributes?: Record<string, unknown>;
    };
    const { variants, categoryAttributes, ...rest } = dto;
    normalizeTextileFields(rest as unknown as Record<string, unknown>);
    const rules = await this.appConfig.getProductGstSlabRules();
    if (variants !== undefined) {
      const norm = validateAndNormalizeSellerVariants(variants);
      const gstPercent = this.appConfig.resolveGstPercentForPrice(
        norm.minPrice,
        rules,
      );
      return this.prisma.product.update({
        where: { id },
        data: {
          ...(rest as Prisma.ProductUncheckedUpdateInput),
          price: norm.minPrice,
          stock: norm.totalStock,
          priceType: 'VARIABLE',
          variants: norm.json,
          gstPercent,
          returnable: true,
          ...(categoryAttributes !== undefined && {
            categoryAttributes: categoryAttributes as Prisma.InputJsonValue,
          }),
        },
      });
    }
    const nextPrice =
      typeof rest.price === 'number'
        ? rest.price
        : (product.price as number);
    const gstPercent = this.appConfig.resolveGstPercentForPrice(
      nextPrice,
      rules,
    );
    return this.prisma.product.update({
      where: { id },
      data: {
        ...rest,
        gstPercent,
        returnable: true,
        ...(categoryAttributes !== undefined && {
          categoryAttributes: categoryAttributes as Prisma.InputJsonValue,
        }),
      },
    });
  }

  async remove(id: string, userId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { seller: true },
    });

    if (!product) throw new NotFoundException('Product not found');

    if (product.seller.userId !== userId) {
      throw new ForbiddenException('You can only delete your own products');
    }

    return this.prisma.product.delete({ where: { id } });
  }

  async findMyProducts(
    userId: string,
    query: PaginationQueryDto,
    filter?: MyListingsQueryDto,
  ): Promise<PaginatedResult<unknown>> {
    const page = Math.max(1, parseInt(String(query?.page ?? 1), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(query?.limit ?? 20), 10) || 20));
    const skip = (page - 1) * limit;
    const baseWhere: Prisma.ProductWhereInput = { seller: { userId } };
    if (filter?.search?.trim()) {
      baseWhere.name = { contains: filter.search.trim(), mode: 'insensitive' };
    }
    // Tab filters must match ProductStatus — "active" was wrongly any row with stock>0 (drafts included).
    if (filter?.status === 'active') {
      baseWhere.status = ProductStatus.ACTIVE;
      baseWhere.stock = { gt: 0 };
    } else if (filter?.status === 'out_of_stock') {
      baseWhere.OR = [
        { status: ProductStatus.OUT_OF_STOCK },
        { status: ProductStatus.ACTIVE, stock: 0 },
      ];
    } else if (filter?.status === 'draft') {
      baseWhere.status = ProductStatus.DRAFT;
    }
    const where = baseWhere;
    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.product.count({ where }),
    ]);
    const totalPages = Math.ceil(total / limit);
    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }
}
