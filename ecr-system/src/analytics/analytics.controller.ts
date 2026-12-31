import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('kpis')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.ACCOUNTS)
  getExecutiveKpis() {
    return this.analyticsService.getExecutiveKpis();
  }

  @Get('trends')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.ACCOUNTS)
  getTrends() {
    return this.analyticsService.getTrends();
  }

  @Get('root-causes')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER)
  getRootCauses() {
    return this.analyticsService.getRootCauses();
  }

  @Get('insights')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER)
  getRuleBasedInsights() {
    return this.analyticsService.getRuleBasedInsights();
  }

  @Get('vendor-intelligence')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.INSPECTOR)
  getVendorIntelligence() {
    return this.analyticsService.getVendorIntelligence();
  }

  @Get('operator-intelligence')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER)
  getOperatorIntelligence() {
    return this.analyticsService.getOperatorIntelligence();
  }

  @Get('material-intelligence')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.INSPECTOR, Role.ACCOUNTS)
  getMaterialIntelligence() {
    return this.analyticsService.getMaterialIntelligence();
  }

  @Get('machine-intelligence')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.INSPECTOR)
  getMachineIntelligence() {
    return this.analyticsService.getMachineIntelligence();
  }

  @Get('sla')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER)
  getSlaMetrics() {
    return this.analyticsService.getSlaMetrics();
  }

  @Get('detailed-breakdown')
  @Roles(Role.ADMIN, Role.GENERAL_MANAGER, Role.SENIOR_MANAGER, Role.SENIOR_APPROVER, Role.ACCOUNTS, Role.INSPECTOR)
  getDetailedBreakdown(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.analyticsService.getDetailedBreakdown(startDate, endDate);
  }
}
