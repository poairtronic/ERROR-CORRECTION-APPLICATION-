import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  Delete,
  ForbiddenException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { DefectReportsService } from './defect-reports.service';
import { DefectReportSerializerInterceptor } from './defect-report-serializer.interceptor';
import { CreateDefectReportDto } from './dto/create-defect-report.dto';
import { InspectReportDto } from './dto/inspect-report.dto';
import { SmReviewDto } from './dto/sm-review.dto';
import { GmApproveDto } from './dto/gm-approve.dto';
import { SeniorApproveDto } from './dto/senior-approve.dto';
import { BulkDeleteDto } from './dto/bulk-delete.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';
import { ReportStatus } from '../common/enums/report-status.enum';

@Controller(['defect-reports', 'reports'])
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(DefectReportSerializerInterceptor)
export class DefectReportsController {
  constructor(private service: DefectReportsService) {}

  @Post()
  @Roles(Role.OPERATOR, Role.INSPECTOR, Role.SENIOR_MANAGER, Role.ADMIN)
  create(@Body() dto: CreateDefectReportDto, @CurrentUser() user) {
    return this.service.create(dto, user);
  }

  @Patch(':id')
  @Roles(Role.OPERATOR, Role.INSPECTOR, Role.SENIOR_MANAGER, Role.ADMIN)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateDefectReportDto,
    @CurrentUser() user,
  ) {
    return this.service.update(id, dto, user);
  }

  // all roles can read; row-level scoping (own vs all) applied in service/query later phases
  @Get()
  findAll(
    @Query('status') status?: string,
    @Query('mine') mine?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @CurrentUser() user?: any,
  ) {
    return this.service.findAll({
      status,
      raisedById: mine === 'true' ? user?.id : undefined,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    }, user);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user) {
    return this.service.findOne(id, user);
  }

  @Patch(':id/inspect')
  @Roles(Role.INSPECTOR)
  inspect(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InspectReportDto, @CurrentUser() user) {
    return this.service.inspect(id, dto, user);
  }

  @Patch(':id/sm-review')
  @Roles(Role.SENIOR_MANAGER)
  smReview(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SmReviewDto, @CurrentUser() user) {
    return this.service.smReview(id, dto, user);
  }

  @Patch(':id/gm-approve')
  @Roles(Role.GENERAL_MANAGER)
  gmApprove(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GmApproveDto, @CurrentUser() user) {
    return this.service.gmApprove(id, dto, user);
  }

  @Patch(':id/senior-approve')
  @Roles(Role.SENIOR_APPROVER)
  seniorApprove(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SeniorApproveDto, @CurrentUser() user) {
    return this.service.seniorApprove(id, dto, user);
  }

  @Get(':id/senior-approval')
  getSeniorApproval(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getSeniorApproval(id);
  }

  @Patch(':id/field')
  @Roles(Role.SENIOR_MANAGER, Role.GENERAL_MANAGER, Role.ACCOUNTS, Role.SENIOR_APPROVER, Role.ADMIN)
  async editField(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { field: string; value: string },
    @CurrentUser() user,
  ) {
    return this.service.editField(id, body.field, body.value, user);
  }

  @Patch(':id/fields')
  @Roles(Role.SENIOR_MANAGER, Role.GENERAL_MANAGER, Role.ACCOUNTS, Role.SENIOR_APPROVER, Role.ADMIN)
  async editFields(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { fields: { field: string; value: any }[] },
    @CurrentUser() user,
  ) {
    return this.service.editFields(id, body.fields, user);
  }

  @Post(':id/images')
  @Roles(Role.OPERATOR, Role.INSPECTOR, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.ADMIN)
  @UseInterceptors(FilesInterceptor('files', 5)) // max 5 files
  async uploadImages(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() user,
  ) {
    return this.service.uploadImages(id, files, user);
  }

  @Delete(':id/images')
  @Roles(Role.OPERATOR, Role.INSPECTOR, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.ADMIN)
  async deleteImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('imageUrl') imageUrl: string,
    @CurrentUser() user,
  ) {
    return this.service.deleteImage(id, imageUrl, user);
  }

  @Patch(':id/status')
  @Roles(Role.SENIOR_MANAGER, Role.GENERAL_MANAGER, Role.ACCOUNTS, Role.ADMIN)
  async transitionStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { status: string; note: string },
    @CurrentUser() user,
  ) {
    if (body.status === ReportStatus.APPROVED) {
      throw new ForbiddenException('GM approval must be performed through the designated approval endpoint');
    }
    return this.service.transitionStatus(id, body.status as any, body.note, user);
  }

  @Patch(':id/issue-components')
  @Roles(Role.STORE_MANAGER)
  async issueComponents(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { remarks: string },
    @CurrentUser() user,
  ) {
    return this.service.issueComponents(id, body, user);
  }

  @Post('bulk-delete')
  @Roles(Role.ADMIN)
  async bulkHardDeletePost(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user,
  ) {
    return this.service.bulkHardDelete(dto.ids, user);
  }

  @Delete('bulk')
  @Roles(Role.ADMIN)
  async bulkHardDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user,
  ) {
    return this.service.bulkHardDelete(dto.ids, user);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  async hardDelete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user,
  ) {
    return this.service.hardDelete(id, user);
  }
}
