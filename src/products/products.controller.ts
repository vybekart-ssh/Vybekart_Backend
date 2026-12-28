import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
  Query,
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductDescriptionService } from './product-description.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { GenerateProductDescriptionDto } from './dto/generate-product-description.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { SellerVerifiedGuard } from '../auth/seller-verified.guard';
import { Role } from '@prisma/client';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { MyListingsQueryDto } from './dto/my-listings-query.dto';

@Controller('products')
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly productDescriptionService: ProductDescriptionService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  create(
    @Request() req: { user: { id: string } },
    @Body() createProductDto: CreateProductDto,
  ) {
    return this.productsService.create(createProductDto, req.user.id);
  }

  @Post('generate-description')
  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  generateDescription(
    @Request() req: { user: { id: string } },
    @Body() dto: GenerateProductDescriptionDto,
  ) {
    return this.productDescriptionService.generate(req.user.id, dto);
  }

  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.productsService.findAll(query);
  }

  @Get('my-listings')
  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  findMyListings(
    @Request() req: { user: { id: string } },
    @Query() q: PaginationQueryDto & MyListingsQueryDto,
  ) {
    const pagination = { page: q.page, limit: q.limit };
    const filter: MyListingsQueryDto = { search: q.search, status: q.status };
    return this.productsService.findMyProducts(req.user.id, pagination, filter);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.productsService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  update(
    @Request() req: { user: { id: string } },
    @Param('id') id: string,
    @Body() updateProductDto: UpdateProductDto,
  ) {
    return this.productsService.update(id, updateProductDto, req.user.id);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  remove(@Request() req: { user: { id: string } }, @Param('id') id: string) {
    return this.productsService.remove(id, req.user.id);
  }
}
