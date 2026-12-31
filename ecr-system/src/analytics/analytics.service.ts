import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DefectReport } from '../defect-reports/defect-report.entity';
import { InspectionDetail } from '../inspection/inspection-detail.entity';
import { SmReview } from '../sm-review/sm-review.entity';
import { GmApproval } from '../gm-approval/gm-approval.entity';
import { ComponentIssue } from '../component-issue/component-issue.entity';
import { AuditLog } from '../audit-log/audit-log.entity';
import { ReportStatus } from '../common/enums/report-status.enum';
import { ResponsibleParty } from '../common/enums/report-status.enum';
import { Vendor } from '../master-data/vendors/vendor.entity';
import { Component } from '../master-data/components/component.entity';
import { Operator } from '../master-data/operators/operator.entity';

@Injectable()
export class AnalyticsService {
  private readonly cache = new Map<string, { data: any; expiry: number }>();

  constructor(
    @InjectRepository(DefectReport) private reportsRepo: Repository<DefectReport>,
    @InjectRepository(InspectionDetail) private inspectRepo: Repository<InspectionDetail>,
    @InjectRepository(SmReview) private smRepo: Repository<SmReview>,
    @InjectRepository(GmApproval) private gmRepo: Repository<GmApproval>,
    @InjectRepository(ComponentIssue) private issueRepo: Repository<ComponentIssue>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
  ) {}

  private async getCached<T>(key: string, ttlMs: number, fetchFn: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    const now = Date.now();
    if (cached && cached.expiry > now) {
      return cached.data;
    }
    const data = await fetchFn();
    this.cache.set(key, { data, expiry: now + ttlMs });
    return data;
  }

  async getExecutiveKpis() {
    return this.getCached('executive_kpis', 10000, async () => {
      const [statusCounts, costs, vendorCases] = await Promise.all([
        this.reportsRepo.createQueryBuilder('r')
          .select('r.status', 'status')
          .addSelect('r.componentsIssued', 'componentsIssued')
          .addSelect('COUNT(r.id)', 'count')
          .groupBy('r.status')
          .addGroupBy('r.componentsIssued')
          .getRawMany(),
        this.inspectRepo.createQueryBuilder('i')
          .select('SUM(i.costEstimate)', 'totalCost')
          .addSelect('SUM(i.lossAmount)', 'totalLoss')
          .getRawOne(),
        this.inspectRepo.count({ where: { responsibleParty: ResponsibleParty.VENDOR } }),
      ]);

      let totalReports = 0;
      let openReports = 0;
      let closedReports = 0;
      let rejectedReports = 0;
      let approvedReports = 0;
      let pendingInspect = 0;
      let pendingAccounts = 0;
      let pendingSm = 0;
      let pendingSeniorApproval = 0;
      let pendingGm = 0;
      let pendingStore = 0;

      for (const row of statusCounts) {
        const count = parseInt(row.count) || 0;
        const status = row.status as ReportStatus;
        const componentsIssued = row.componentsIssued === true || row.componentsIssued === 'true' || row.componentsIssued === 1 || row.componentsIssued === '1';

        totalReports += count;

        if (componentsIssued || status === ReportStatus.CLOSED) {
          closedReports += count;
        }

        if (status === ReportStatus.REJECTED) {
          rejectedReports += count;
        }
        
        if (status === ReportStatus.APPROVED) {
          approvedReports += count;
        }

        if (status === ReportStatus.PENDING_INSPECTION || status === ReportStatus.INSPECTOR_DRAFT) {
          pendingInspect += count;
        } else if (status === ReportStatus.PENDING_ACCOUNTS_REVIEW || status === ReportStatus.ACCOUNTS_DRAFT) {
          pendingAccounts += count;
        } else if (status === ReportStatus.PENDING_SM_REVIEW) {
          pendingSm += count;
        } else if (status === ReportStatus.PENDING_SENIOR_APPROVAL) {
          pendingSeniorApproval += count;
        } else if (status === ReportStatus.PENDING_GM_APPROVAL) {
          pendingGm += count;
        } else if (status === ReportStatus.APPROVED && !componentsIssued) {
          pendingStore += count;
        }
      }

      openReports = totalReports - closedReports - rejectedReports;

      return {
        totalReports,
        openReports,
        closedReports,
        rejectedReports,
        approvedReports,
        pendingInspect,
        pendingAccounts,
        pendingSm,
        pendingSeniorApproval,
        pendingGm,
        pendingStore,
        totalCost: costs?.totalCost ? parseFloat(costs.totalCost) : 0,
        totalLoss: costs?.totalLoss ? parseFloat(costs.totalLoss) : 0,
        vendorCases,
      };
    });
  }

  async getTrends() {
    return this.getCached('trends', 10000, async () => {
      // defects grouped by month (PostgreSQL query)
      const monthly = await this.reportsRepo.createQueryBuilder('r')
        .select("to_char(r.createdAt, 'YYYY-MM')", 'month')
        .addSelect('COUNT(r.id)', 'count')
        .groupBy('month')
        .orderBy('month', 'ASC')
        .getRawMany();

      // defects grouped by day (PostgreSQL query)
      const daily = await this.reportsRepo.createQueryBuilder('r')
        .select("to_char(r.createdAt, 'YYYY-MM-DD')", 'day')
        .addSelect('COUNT(r.id)', 'count')
        .groupBy('day')
        .orderBy('day', 'ASC')
        .getRawMany();

      return { monthly, daily };
    });
  }

  async getRootCauses() {
    return this.getCached('root_causes', 10000, async () => {
      return this.inspectRepo.createQueryBuilder('i')
        .select('i.rootCause', 'cause')
        .addSelect('COUNT(i.id)', 'count')
        .groupBy('i.rootCause')
        .orderBy('count', 'DESC')
        .limit(10)
        .getRawMany();
    });
  }

  async getRuleBasedInsights() {
    return this.getCached('insights', 10000, async () => {
      const insights: string[] = [];

      const [recentVendorDefects, costResult, open] = await Promise.all([
        this.inspectRepo.count({ where: { responsibleParty: ResponsibleParty.VENDOR } }),
        this.inspectRepo.createQueryBuilder('i').select('SUM(i.costEstimate)', 'totalCost').getRawOne(),
        this.reportsRepo.count({ where: { status: ReportStatus.PENDING_INSPECTION } }),
      ]);

      if (recentVendorDefects > 10) {
        insights.push(`High vendor defect rate: ${recentVendorDefects} defects attributed to vendors.`);
      }

      const totalCost = costResult?.totalCost ? parseFloat(costResult.totalCost) : 0;
      if (totalCost > 10000) {
        insights.push(`Rework costs have exceeded budget thresholds (Total: ₹${Math.round(totalCost).toLocaleString('en-IN')}).`);
      }

      if (open > 5) {
        insights.push(`Inspection bottleneck detected: ${open} reports awaiting inspection.`);
      }

      return insights;
    });
  }

  async getVendorIntelligence() {
    return this.getCached('vendor_intel', 10000, async () => {
      return this.inspectRepo.createQueryBuilder('i')
        .leftJoin(Vendor, 'v', "v.id = CASE WHEN i.responsibleId ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CAST(i.responsibleId AS uuid) ELSE NULL END")
        .select("COALESCE(NULLIF(TRIM(v.name), ''), NULLIF(TRIM(i.responsibleId), ''), 'Unknown')", 'vendor')
        .addSelect('COUNT(i.id)', 'defects')
        .where('i.responsibleParty = :party', { party: ResponsibleParty.VENDOR })
        .groupBy("COALESCE(NULLIF(TRIM(v.name), ''), NULLIF(TRIM(i.responsibleId), ''), 'Unknown')")
        .orderBy('defects', 'DESC')
        .limit(10)
        .getRawMany();
    });
  }

  async getOperatorIntelligence() {
    return this.getCached('operator_intel', 10000, async () => {
      return this.inspectRepo.createQueryBuilder('i')
        .leftJoin(Operator, 'o', "o.id = CASE WHEN i.responsibleId ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CAST(i.responsibleId AS uuid) ELSE NULL END")
        .select("COALESCE(NULLIF(TRIM(o.name), ''), NULLIF(TRIM(i.responsibleId), ''), 'Unknown')", 'operator')
        .addSelect('COUNT(i.id)', 'defects')
        .addSelect('COUNT(i.id)', 'defectsCaused')
        .where('i.responsibleParty = :party', { party: ResponsibleParty.OPERATOR })
        .groupBy("COALESCE(NULLIF(TRIM(o.name), ''), NULLIF(TRIM(i.responsibleId), ''), 'Unknown')")
        .orderBy('defects', 'DESC')
        .limit(10)
        .getRawMany();
    });
  }

  async getMaterialIntelligence() {
    return this.getCached('material_intel', 10000, async () => {
      return this.inspectRepo.createQueryBuilder('i')
        .leftJoin(DefectReport, 'r', 'r.id = i.reportId')
        .select("COALESCE(NULLIF(TRIM(i.responsibleId), ''), NULLIF(TRIM(r.componentName), ''), 'Unknown')", 'material')
        .addSelect('COUNT(i.id)', 'defects')
        .addSelect('SUM(COALESCE(i.costEstimate, 0))', 'cost')
        .addSelect('SUM(COALESCE(i.materialCost, 0))', 'materialCost')
        .where('i.responsibleParty = :party', { party: ResponsibleParty.MATERIAL })
        .groupBy("COALESCE(NULLIF(TRIM(i.responsibleId), ''), NULLIF(TRIM(r.componentName), ''), 'Unknown')")
        .orderBy('defects', 'DESC')
        .limit(10)
        .getRawMany();
    });
  }

  async getMachineIntelligence() {
    return this.getCached('machine_intel', 10000, async () => {
      return this.inspectRepo.createQueryBuilder('i')
        .leftJoin(Component, 'c', "c.id = CASE WHEN i.responsibleId ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CAST(i.responsibleId AS uuid) ELSE NULL END")
        .select('c.name', 'machine')
        .addSelect('COUNT(i.id)', 'failures')
        .where('i.responsibleParty = :party', { party: ResponsibleParty.MACHINE })
        .groupBy('c.name')
        .orderBy('failures', 'DESC')
        .getRawMany();
    });
  }

  async getSlaMetrics() {
    return this.getCached('sla_metrics', 10000, async () => {
      const [result, statusCounts] = await Promise.all([
        this.reportsRepo.createQueryBuilder('r')
          .select('AVG(EXTRACT(EPOCH FROM (r.updatedAt - r.createdAt)) / 86400.0)', 'avgResolutionDays')
          .where('r.status = :status', { status: ReportStatus.CLOSED })
          .getRawOne(),
        this.reportsRepo.createQueryBuilder('r')
          .select('r.status', 'status')
          .addSelect('r.componentsIssued', 'componentsIssued')
          .addSelect('COUNT(r.id)', 'count')
          .where('r.status IN (:...statuses)', {
            statuses: [
              ReportStatus.PENDING_INSPECTION,
              ReportStatus.INSPECTOR_DRAFT,
              ReportStatus.PENDING_ACCOUNTS_REVIEW,
              ReportStatus.ACCOUNTS_DRAFT,
              ReportStatus.PENDING_SM_REVIEW,
              ReportStatus.PENDING_SENIOR_APPROVAL,
              ReportStatus.PENDING_GM_APPROVAL,
              ReportStatus.APPROVED
            ]
          })
          .groupBy('r.status')
          .addGroupBy('r.componentsIssued')
          .getRawMany(),
      ]);

      let pendingInspect = 0;
      let pendingAccounts = 0;
      let pendingSm = 0;
      let pendingSeniorApproval = 0;
      let pendingGm = 0;
      let pendingStore = 0;

      for (const row of statusCounts) {
        const count = parseInt(row.count) || 0;
        const status = row.status as ReportStatus;
        const componentsIssued = row.componentsIssued === true || row.componentsIssued === 'true' || row.componentsIssued === 1;

        if (status === ReportStatus.PENDING_INSPECTION || status === ReportStatus.INSPECTOR_DRAFT) {
          pendingInspect += count;
        } else if (status === ReportStatus.PENDING_ACCOUNTS_REVIEW || status === ReportStatus.ACCOUNTS_DRAFT) {
          pendingAccounts += count;
        } else if (status === ReportStatus.PENDING_SM_REVIEW) {
          pendingSm += count;
        } else if (status === ReportStatus.PENDING_SENIOR_APPROVAL) {
          pendingSeniorApproval += count;
        } else if (status === ReportStatus.PENDING_GM_APPROVAL) {
          pendingGm += count;
        } else if (status === ReportStatus.APPROVED && !componentsIssued) {
          pendingStore += count;
        }
      }

      return {
        averageResolutionDays: result?.avgResolutionDays ? parseFloat(result.avgResolutionDays).toFixed(1) : 0,
        inspectionQueue: pendingInspect,
        accountsQueue: pendingAccounts,
        smQueue: pendingSm,
        seniorApprovalQueue: pendingSeniorApproval,
        gmQueue: pendingGm,
        storeQueue: pendingStore
      };
    });
  }

  async getDetailedBreakdown(startDate?: string, endDate?: string) {
    const startBound = startDate ? new Date(`${startDate}T00:00:00.000Z`) : null;
    const endBound = endDate ? new Date(`${endDate}T23:59:59.999Z`) : null;
    const hasStart = Boolean(startBound && !Number.isNaN(startBound.getTime()));
    const hasEnd = Boolean(endBound && !Number.isNaN(endBound.getTime()));
    const cacheKey = `detailed_breakdown_${hasStart ? startDate : 'all'}_${hasEnd ? endDate : 'all'}`;

    const applyDateRange = (qb: any) => {
      if (hasStart) {
        qb.andWhere('r.createdAt >= :startBound', { startBound });
      }
      if (hasEnd) {
        qb.andWhere('r.createdAt <= :endBound', { endBound });
      }
      return qb;
    };

    return this.getCached(cacheKey, 10000, async () => {
      const monthlyQb = applyDateRange(
        this.reportsRepo.createQueryBuilder('r')
          .leftJoin(InspectionDetail, 'i', 'i.reportId = r.id')
          .select("to_char(r.\"createdAt\", 'YYYY-MM')", 'month')
          .addSelect("COALESCE(CAST(i.\"responsibleParty\" AS text), 'UNASSIGNED')", 'party')
          .addSelect('COUNT(r.id)', 'count')
          .addSelect(`SUM(CASE WHEN r."componentsIssued" = true OR r.status = '${ReportStatus.CLOSED}' THEN 1 ELSE 0 END)`, 'closed')
          .addSelect(`SUM(CASE WHEN r.status = '${ReportStatus.REJECTED}' THEN 1 ELSE 0 END)`, 'rejected')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .addSelect('SUM(COALESCE(i."lossAmount", 0))', 'totalLoss')
          .where('1=1')
          .groupBy("to_char(r.\"createdAt\", 'YYYY-MM')")
          .addGroupBy("COALESCE(CAST(i.\"responsibleParty\" AS text), 'UNASSIGNED')")
          .orderBy('month', 'DESC'),
      );

      const responsibilityQb = applyDateRange(
        this.reportsRepo.createQueryBuilder('r')
          .leftJoin(InspectionDetail, 'i', 'i.reportId = r.id')
          .select("COALESCE(CAST(i.\"responsibleParty\" AS text), 'UNASSIGNED')", 'party')
          .addSelect('COUNT(r.id)', 'count')
          .addSelect(`SUM(CASE WHEN r."componentsIssued" = true OR r.status = '${ReportStatus.CLOSED}' THEN 1 ELSE 0 END)`, 'closed')
          .addSelect(`SUM(CASE WHEN r.status = '${ReportStatus.REJECTED}' THEN 1 ELSE 0 END)`, 'rejected')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .addSelect('SUM(COALESCE(i."lossAmount", 0))', 'totalLoss')
          .where('1=1')
          .groupBy("COALESCE(CAST(i.\"responsibleParty\" AS text), 'UNASSIGNED')")
          .orderBy('count', 'DESC'),
      );

      const entityQb = applyDateRange(
        this.inspectRepo.createQueryBuilder('i')
          .innerJoin(DefectReport, 'r', 'r.id = i.reportId')
          .leftJoin(Vendor, 'v', "i.\"responsibleParty\" = 'VENDOR' AND v.id = CASE WHEN i.\"responsibleId\" ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CAST(i.\"responsibleId\" AS uuid) ELSE NULL END")
          .leftJoin(Operator, 'o', "i.\"responsibleParty\" = 'OPERATOR' AND o.id = CASE WHEN i.\"responsibleId\" ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN CAST(i.\"responsibleId\" AS uuid) ELSE NULL END")
          .select("CAST(i.\"responsibleParty\" AS text)", 'party')
          .addSelect("COALESCE(NULLIF(TRIM(v.name), ''), NULLIF(TRIM(o.name), ''), NULLIF(TRIM(i.\"responsibleId\"), ''), 'Unassigned')", 'name')
          .addSelect('COUNT(i.id)', 'defects')
          .addSelect(`SUM(CASE WHEN r."componentsIssued" = true OR r.status = '${ReportStatus.CLOSED}' THEN 1 ELSE 0 END)`, 'closed')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .addSelect('SUM(COALESCE(i."lossAmount", 0))', 'totalLoss')
          .where('1=1')
          .groupBy("CAST(i.\"responsibleParty\" AS text)")
          .addGroupBy("COALESCE(NULLIF(TRIM(v.name), ''), NULLIF(TRIM(o.name), ''), NULLIF(TRIM(i.\"responsibleId\"), ''), 'Unassigned')")
          .orderBy('defects', 'DESC'),
      );

      const componentQb = applyDateRange(
        this.reportsRepo.createQueryBuilder('r')
          .leftJoin(InspectionDetail, 'i', 'i.reportId = r.id')
          .select("COALESCE(NULLIF(TRIM(r.\"componentName\"), ''), 'Unknown')", 'component')
          .addSelect('COUNT(r.id)', 'defects')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .where('1=1')
          .groupBy("COALESCE(NULLIF(TRIM(r.\"componentName\"), ''), 'Unknown')")
          .orderBy('defects', 'DESC')
          .limit(12),
      );

      const errorTypeQb = applyDateRange(
        this.reportsRepo.createQueryBuilder('r')
          .leftJoin(InspectionDetail, 'i', 'i.reportId = r.id')
          .select("UPPER(COALESCE(NULLIF(TRIM(r.\"errorTypeName\"), ''), NULLIF(TRIM(i.\"errorType\"), ''), 'UNSPECIFIED'))", 'errorType')
          .addSelect('COUNT(r.id)', 'defects')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .where('1=1')
          .groupBy("UPPER(COALESCE(NULLIF(TRIM(r.\"errorTypeName\"), ''), NULLIF(TRIM(i.\"errorType\"), ''), 'UNSPECIFIED'))")
          .orderBy('defects', 'DESC')
          .limit(12),
      );

      const stageQb = applyDateRange(
        this.reportsRepo.createQueryBuilder('r')
          .leftJoin(InspectionDetail, 'i', 'i.reportId = r.id')
          .select("COALESCE(NULLIF(TRIM(r.rejection_failed_stage), ''), NULLIF(TRIM(i.rejection_failed_stage), ''), NULLIF(TRIM(r.\"stageOfFailure\"), ''), 'Unspecified')", 'stage')
          .addSelect('COUNT(r.id)', 'defects')
          .addSelect('SUM(COALESCE(i."costEstimate", 0))', 'totalCost')
          .where('1=1')
          .groupBy("COALESCE(NULLIF(TRIM(r.rejection_failed_stage), ''), NULLIF(TRIM(i.rejection_failed_stage), ''), NULLIF(TRIM(r.\"stageOfFailure\"), ''), 'Unspecified')")
          .orderBy('defects', 'DESC')
          .limit(12),
      );

      const [monthlyByPartyRaw, responsibilityRaw, entityRaw, componentRaw, errorTypeRaw, stageRaw] = await Promise.all([
        monthlyQb.getRawMany(),
        responsibilityQb.getRawMany(),
        entityQb.getRawMany(),
        componentQb.getRawMany(),
        errorTypeQb.getRawMany(),
        stageQb.getRawMany(),
      ]);

      // Build unified month-wise matrix
      const monthMap = new Map<string, any>();
      for (const row of monthlyByPartyRaw) {
        const month = row.month || 'Unknown';
        if (!monthMap.has(month)) {
          monthMap.set(month, {
            month,
            total: 0,
            open: 0,
            closed: 0,
            rejected: 0,
            totalCost: 0,
            totalLoss: 0,
            VENDOR: 0,
            OPERATOR: 0,
            MATERIAL: 0,
            INLINE_QUALITY: 0,
            VENDOR_QUALITY: 0,
            DESIGN_TEAM: 0,
            CUSTOMER: 0,
            MACHINE: 0,
            PROCESS: 0,
            UNASSIGNED: 0,
          });
        }
        const entry = monthMap.get(month);
        const count = parseInt(row.count, 10) || 0;
        const closed = parseInt(row.closed, 10) || 0;
        const rejected = parseInt(row.rejected, 10) || 0;
        const cost = parseFloat(row.totalCost) || 0;
        const loss = parseFloat(row.totalLoss) || 0;
        const party = row.party || 'UNASSIGNED';

        entry.total += count;
        entry.closed += closed;
        entry.rejected += rejected;
        entry.open += Math.max(0, count - closed - rejected);
        entry.totalCost += cost;
        entry.totalLoss += loss;
        entry[party] = (entry[party] || 0) + count;
      }

      const monthlyBreakdown = Array.from(monthMap.values())
        .map(m => ({
          ...m,
          others: (m.INLINE_QUALITY || 0) + (m.VENDOR_QUALITY || 0) + (m.DESIGN_TEAM || 0) + (m.CUSTOMER || 0) + (m.MACHINE || 0) + (m.PROCESS || 0) + (m.UNASSIGNED || 0),
          avgCost: m.total > 0 ? Math.round(m.totalCost / m.total) : 0,
        }))
        .sort((a, b) => b.month.localeCompare(a.month));

      const totalCountAll = responsibilityRaw.reduce((s, r) => s + (parseInt(r.count, 10) || 0), 0);
      const responsibilityBreakdown = responsibilityRaw.map(r => {
        const count = parseInt(r.count, 10) || 0;
        const closed = parseInt(r.closed, 10) || 0;
        const rejected = parseInt(r.rejected, 10) || 0;
        const totalCost = parseFloat(r.totalCost) || 0;
        return {
          party: r.party || 'UNASSIGNED',
          count,
          open: Math.max(0, count - closed - rejected),
          closed,
          rejected,
          percentage: totalCountAll > 0 ? Number(((count / totalCountAll) * 100).toFixed(1)) : 0,
          totalCost,
          totalLoss: parseFloat(r.totalLoss) || 0,
          avgCost: count > 0 ? Math.round(totalCost / count) : 0,
        };
      });

      const entityBreakdown = entityRaw.map(r => {
        const defects = parseInt(r.defects, 10) || 0;
        const closed = parseInt(r.closed, 10) || 0;
        const totalCost = parseFloat(r.totalCost) || 0;
        return {
          party: r.party || 'UNASSIGNED',
          name: r.name || 'Unassigned',
          defects,
          open: Math.max(0, defects - closed),
          closed,
          totalCost,
          totalLoss: parseFloat(r.totalLoss) || 0,
          avgCost: defects > 0 ? Math.round(totalCost / defects) : 0,
        };
      });

      const componentBreakdown = componentRaw.map(r => ({
        name: r.component,
        defects: parseInt(r.defects, 10) || 0,
        totalCost: parseFloat(r.totalCost) || 0,
      }));

      const errorTypeBreakdown = errorTypeRaw.map(r => ({
        name: r.errorType,
        defects: parseInt(r.defects, 10) || 0,
        totalCost: parseFloat(r.totalCost) || 0,
      }));

      const stageBreakdown = stageRaw.map(r => ({
        name: r.stage,
        defects: parseInt(r.defects, 10) || 0,
        totalCost: parseFloat(r.totalCost) || 0,
      }));

      return {
        monthlyBreakdown,
        responsibilityBreakdown,
        entityBreakdown,
        componentBreakdown,
        errorTypeBreakdown,
        stageBreakdown,
      };
    });
  }
}
