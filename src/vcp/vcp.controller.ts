import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ApplyVcpDto } from './dto/apply-vcp.dto';
import { BookVcpAppointmentDto } from './dto/book-vcp-appointment.dto';
import { VcpService } from './vcp.service';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { Role } from '@prisma/client';
import { SellerVerifiedGuard } from '../auth/seller-verified.guard';

@Controller('vcp')
export class VcpController {
  constructor(private readonly vcp: VcpService) {}

  @UseGuards(JwtAuthGuard)
  @Get('status')
  getStatus(@Request() req: { user: { id: string } }) {
    return this.vcp.getStatus(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('apply')
  apply(
    @Request() req: { user: { id: string } },
    @Body() dto: ApplyVcpDto,
  ) {
    return this.vcp.apply(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  @Get('creators')
  listCreators() {
    return this.vcp.listApprovedCreators();
  }

  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  @Post('appointments')
  bookAppointment(
    @Request() req: { user: { id: string } },
    @Body() dto: BookVcpAppointmentDto,
  ) {
    return this.vcp.bookAppointment(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, SellerVerifiedGuard)
  @Roles(Role.SELLER)
  @Get('appointments/mine')
  myAppointments(@Request() req: { user: { id: string } }) {
    return this.vcp.listSellerAppointments(req.user.id);
  }

  /** Logged-in buyer (creator) — their shoot appointments. */
  @UseGuards(JwtAuthGuard)
  @Get('appointments/as-creator')
  myCreatorAppointments(@Request() req: { user: { id: string } }) {
    return this.vcp.listCreatorAppointments(req.user.id);
  }
}
