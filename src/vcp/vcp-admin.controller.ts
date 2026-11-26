import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Role, VcpAppointmentStatus } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  ReviewVcpApplicationDto,
  ReviewVcpAppointmentDto,
} from './dto/book-vcp-appointment.dto';
import { VcpService } from './vcp.service';

@Controller('admin/vcp')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class VcpAdminController {
  constructor(private readonly vcp: VcpService) {}

  @Get('applications')
  listApplications(
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.vcp.listApplications({
      status,
      q,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get('applications/:id')
  getApplication(@Param('id') id: string) {
    return this.vcp.getApplication(id);
  }

  @Patch('applications/:id/approve')
  approve(
    @Param('id') id: string,
    @Request() req: { user: { id: string } },
    @Body() dto: ReviewVcpApplicationDto,
  ) {
    return this.vcp.approveApplication(id, req.user.id, dto.note);
  }

  @Patch('applications/:id/reject')
  reject(
    @Param('id') id: string,
    @Request() req: { user: { id: string } },
    @Body() dto: ReviewVcpApplicationDto,
  ) {
    return this.vcp.rejectApplication(id, req.user.id, dto.reason);
  }

  @Get('appointments')
  listAppointments(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.vcp.listAdminAppointments({
      status,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Patch('appointments/:id/confirm')
  confirmAppointment(
    @Param('id') id: string,
    @Request() req: { user: { id: string } },
    @Body() dto: ReviewVcpAppointmentDto,
  ) {
    return this.vcp.updateAppointmentStatus(
      id,
      req.user.id,
      VcpAppointmentStatus.CONFIRMED,
      dto.note,
    );
  }

  @Patch('appointments/:id/cancel')
  cancelAppointment(
    @Param('id') id: string,
    @Request() req: { user: { id: string } },
    @Body() dto: ReviewVcpAppointmentDto,
  ) {
    return this.vcp.updateAppointmentStatus(
      id,
      req.user.id,
      VcpAppointmentStatus.CANCELLED,
      dto.note,
    );
  }

  @Patch('appointments/:id/complete')
  completeAppointment(
    @Param('id') id: string,
    @Request() req: { user: { id: string } },
    @Body() dto: ReviewVcpAppointmentDto,
  ) {
    return this.vcp.updateAppointmentStatus(
      id,
      req.user.id,
      VcpAppointmentStatus.COMPLETED,
      dto.note,
    );
  }
}
