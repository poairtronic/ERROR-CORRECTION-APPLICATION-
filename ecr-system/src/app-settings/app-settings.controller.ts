import { Body, Controller, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { AppSettingsService } from './app-settings.service';
import { UpdateAppSettingsDto } from './dto/update-app-settings.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('app-settings')
@UseGuards(JwtAuthGuard)
export class AppSettingsController {
  constructor(private readonly appSettingsService: AppSettingsService) {}

  @Get()
  getSettings() {
    return this.appSettingsService.getSettings();
  }

  @Patch()
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  updateSettings(
    @Body() dto: UpdateAppSettingsDto,
    @CurrentUser() user: { id: string; role: string },
  ) {
    return this.appSettingsService.updateActiveFlowType(dto, user);
  }

  @Get('audit-logs')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getAuditLogs(@Query('limit') limit?: string) {
    return this.appSettingsService.getAuditLogs(limit ? Number(limit) : 50);
  }
}
