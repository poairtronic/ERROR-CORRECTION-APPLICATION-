import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DefectReport } from './defect-report.entity';
import { InspectionDetail } from '../inspection/inspection-detail.entity';
import { SmReview } from '../sm-review/sm-review.entity';
import { GmApproval } from '../gm-approval/gm-approval.entity';
import { SeniorApproval } from '../senior-approval/senior-approval.entity';
import { AuditLog, AuditActionType } from '../audit-log/audit-log.entity';
import { InspectReportDto } from './dto/inspect-report.dto';
import { SmReviewDto } from './dto/sm-review.dto';
import { GmApproveDto } from './dto/gm-approve.dto';
import { SeniorApproveDto } from './dto/senior-approve.dto';
import { ReportStatus, RaisedByRole, ResponsibleParty, FlowType } from '../common/enums/report-status.enum';
import { Role } from '../common/enums/role.enum';
import { ActingUser } from './defect-reports.types';
import { calculateTotalCost } from './utils/cost-calculator';
import { ComponentIssueService } from '../component-issue/component-issue.service';
import { ComponentIssue } from '../component-issue/component-issue.entity';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const VALID_TRANSITIONS_TYPE_1: Record<ReportStatus, ReportStatus[]> = {
  [ReportStatus.DRAFT]: [ReportStatus.PENDING_INSPECTION, ReportStatus.PENDING_ACCOUNTS_REVIEW, ReportStatus.PENDING_SM_REVIEW],
  [ReportStatus.PENDING_INSPECTION]: [ReportStatus.PENDING_ACCOUNTS_REVIEW, ReportStatus.INSPECTOR_DRAFT],
  [ReportStatus.INSPECTOR_DRAFT]: [ReportStatus.PENDING_ACCOUNTS_REVIEW, ReportStatus.INSPECTOR_DRAFT],
  [ReportStatus.PENDING_ACCOUNTS_REVIEW]: [ReportStatus.PENDING_SM_REVIEW, ReportStatus.ACCOUNTS_DRAFT],
  [ReportStatus.ACCOUNTS_DRAFT]: [ReportStatus.PENDING_SM_REVIEW, ReportStatus.ACCOUNTS_DRAFT],
  [ReportStatus.PENDING_SM_REVIEW]: [ReportStatus.PENDING_GM_APPROVAL, ReportStatus.REJECTED],
  [ReportStatus.PENDING_SENIOR_APPROVAL]: [],
  [ReportStatus.PENDING_GM_APPROVAL]: [ReportStatus.APPROVED, ReportStatus.REJECTED],
  [ReportStatus.APPROVED]: [ReportStatus.COMPONENTS_ISSUED, ReportStatus.CLOSED],
  [ReportStatus.COMPONENTS_ISSUED]: [ReportStatus.REWORK_IN_PROGRESS, ReportStatus.NEW_PRODUCTION, ReportStatus.CLOSED],
  [ReportStatus.REWORK_IN_PROGRESS]: [ReportStatus.NEW_PRODUCTION, ReportStatus.CLOSED],
  [ReportStatus.NEW_PRODUCTION]: [ReportStatus.CLOSED],
  [ReportStatus.REJECTED]: [],
  [ReportStatus.CLOSED]: [],
};

export const VALID_TRANSITIONS_TYPE_2: Record<ReportStatus, ReportStatus[]> = {
  [ReportStatus.DRAFT]: [ReportStatus.PENDING_INSPECTION, ReportStatus.PENDING_ACCOUNTS_REVIEW],
  [ReportStatus.PENDING_INSPECTION]: [ReportStatus.PENDING_ACCOUNTS_REVIEW, ReportStatus.INSPECTOR_DRAFT],
  [ReportStatus.INSPECTOR_DRAFT]: [ReportStatus.PENDING_ACCOUNTS_REVIEW, ReportStatus.INSPECTOR_DRAFT],
  [ReportStatus.PENDING_ACCOUNTS_REVIEW]: [ReportStatus.PENDING_SENIOR_APPROVAL, ReportStatus.ACCOUNTS_DRAFT],
  [ReportStatus.ACCOUNTS_DRAFT]: [ReportStatus.PENDING_SENIOR_APPROVAL, ReportStatus.ACCOUNTS_DRAFT],
  [ReportStatus.PENDING_SM_REVIEW]: [],
  [ReportStatus.PENDING_SENIOR_APPROVAL]: [ReportStatus.APPROVED, ReportStatus.REJECTED],
  [ReportStatus.PENDING_GM_APPROVAL]: [],
  [ReportStatus.APPROVED]: [ReportStatus.COMPONENTS_ISSUED, ReportStatus.CLOSED],
  [ReportStatus.COMPONENTS_ISSUED]: [ReportStatus.REWORK_IN_PROGRESS, ReportStatus.NEW_PRODUCTION, ReportStatus.CLOSED],
  [ReportStatus.REWORK_IN_PROGRESS]: [ReportStatus.NEW_PRODUCTION, ReportStatus.CLOSED],
  [ReportStatus.NEW_PRODUCTION]: [ReportStatus.CLOSED],
  [ReportStatus.REJECTED]: [],
  [ReportStatus.CLOSED]: [],
};

@Injectable()
export class DefectReportsWorkflowService {
  private readonly logger = new Logger(DefectReportsWorkflowService.name);

  private getReportFlowType(report: DefectReport): FlowType {
    return report.flowType === FlowType.TYPE_2 ? FlowType.TYPE_2 : FlowType.TYPE_1;
  }

  constructor(
    @InjectRepository(DefectReport)
    private readonly reportsRepo: Repository<DefectReport>,
    @InjectRepository(InspectionDetail)
    private readonly inspectionRepo: Repository<InspectionDetail>,
    @InjectRepository(SmReview)
    private readonly smReviewRepo: Repository<SmReview>,
    @InjectRepository(GmApproval)
    private readonly gmApprovalRepo: Repository<GmApproval>,
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    private readonly events: EventEmitter2,
    private readonly componentIssueService: ComponentIssueService,
  ) {}

  public async logStatusChange(
    reportId: string,
    actor: ActingUser,
    from: ReportStatus,
    to: ReportStatus,
    note?: string,
    manager?: EntityManager,
  ) {
    const repo = manager ? manager.getRepository(AuditLog) : this.auditRepo;
    await repo.save(
      repo.create({
        reportId,
        actorId: actor.id,
        actorRole: actor.role,
        actionType: AuditActionType.STATUS_CHANGE,
        fromStatus: from,
        toStatus: to,
        note,
      }),
    );
  }

  public emitStatusChange(
    report: DefectReport,
    fromStatus?: ReportStatus,
    actor?: ActingUser,
    actionTaken?: string,
    comments?: string,
    messageToSm?: string,
  ) {
    try {
      const payload = {
        reportId: report.id,
        reportNumber: report.reportNumber,
        status: report.status,
        fromStatus,
        actor,
        actionTaken,
        comments,
        messageToSm,
      };
      if (report.status === ReportStatus.APPROVED) {
        console.log('[DEBUG-GM-APPROVE] Emitting report.status.changed with payload:', JSON.stringify(payload));
      }
      this.events.emit('report.status.changed', payload);
    } catch (error: any) {
      console.error(
        `[NOTIFICATION_ERROR] Failed to emit status change for report ${report.reportNumber}: ${error.message}. ` +
        `Report status was updated successfully. Email/notification delivery will be retried.`
      );
    }
  }

  async inspect(reportId: string, dto: InspectReportDto, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] Inspect endpoint entered. ReportId: ${reportId}, saveAsDraft: ${dto.saveAsDraft}`);
    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;
    let transitionReason: string | undefined = undefined;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] Inspect - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const inspectionRepo = manager.getRepository(InspectionDetail);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        if (report.status !== ReportStatus.PENDING_INSPECTION && report.status !== ReportStatus.INSPECTOR_DRAFT) {
          throw new BadRequestException('Report is not pending inspection or inspector draft');
        }

        // Validate required fields on final submit (not draft)
        if (!dto.saveAsDraft) {
          if (!dto.responsibleParty) {
            throw new BadRequestException('Responsible party is required when submitting inspection');
          }
          if (dto.costEstimate == null && dto.costEstimate !== 0) {
            throw new BadRequestException('Cost estimate is required when submitting inspection');
          }
        }

        let inspection = await inspectionRepo.findOne({
          where: { reportId: report.id },
        });
        if (!inspection) {
          inspection = inspectionRepo.create({ reportId: report.id });
        } else {
          inspection.reportId = report.id;
        }
        const isRejection = dto.inspectionType === 'REJECTION' || report.inspectionType === 'REJECTION';
        Object.assign(inspection, {
          inspectorId: actor.id,
          errorType: dto.errorType || (isRejection ? 'Rejection' : 'Rework'),
          rootCause: dto.rootCause || (isRejection ? 'Rejection' : 'Rework'),
          responsibleParty: dto.responsibleParty,
          responsibleId: dto.responsibleId,
          decision: dto.decision || (isRejection ? 'SCRAP' : 'REWORK'),
          alternativeNote: dto.alternativeNote,
          timeEstimateHours: dto.timeEstimateHours,
          lossAmount: dto.lossAmount,
          reworkDescription: dto.reworkDescription,
          rejectionProcessTemplate: dto.rejectionProcessTemplate,
          rejectionFailedStage: dto.rejectionFailedStage,
          rejectionStageCosts: dto.rejectionStageCosts,
          rejectionDescription: dto.rejectionDescription,
          dcNumber: dto.dcNumber,
        });

        report.inspectionDetail = inspection;
        inspection.costEstimate = dto.costEstimate ?? calculateTotalCost(report);
        await inspectionRepo.save(inspection);

        if (dto.inspectionType) {
          report.inspectionType = dto.inspectionType;
        }

        if (isRejection) {
          report.rejectionProcessTemplate = dto.rejectionProcessTemplate;
          report.rejectionFailedStage = dto.rejectionFailedStage;
          report.rejectionStageCosts = dto.rejectionStageCosts;
          report.rejectionDescription = dto.rejectionDescription;
        }

        from = report.status;
        if (dto.saveAsDraft) {
          report.status = ReportStatus.INSPECTOR_DRAFT;
        } else {
          report.status = ReportStatus.PENDING_ACCOUNTS_REVIEW;
        }
        await reportsRepo.save(report);
        transitionReason = dto.saveAsDraft ? 'Saved as draft by inspector' : 'Inspection complete';
        await this.logStatusChange(report.id, actor, from, report.status, transitionReason, manager);

        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;
        if (report.smReview) delete (report.smReview as any).report;
        if (report.gmApproval) delete (report.gmApproval as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] Inspect - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] Inspect - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit event outside the transaction boundary and ONLY if not draft
    if (!dto.saveAsDraft) {
      this.logger.log(`[FLOW_DIAGNOSTICS] Inspect - Event emitted (emitStatusChange)`);
      this.emitStatusChange(result, from, actor, transitionReason, transitionReason);
    } else {
      this.logger.log(`[FLOW_DIAGNOSTICS] Inspect - Saved as draft, no event emitted.`);
    }

    return result;
  }

  async smReview(reportId: string, dto: SmReviewDto, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] SM Review endpoint entered. ReportId: ${reportId}`);
    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] SM Review - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const smReviewRepo = manager.getRepository(SmReview);
        const auditRepo = manager.getRepository(AuditLog);
        const inspectionRepo = manager.getRepository(InspectionDetail);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        if (this.getReportFlowType(report) === FlowType.TYPE_2) {
          throw new ForbiddenException('Senior Manager review is not available for TYPE_2 reports');
        }

        if (report.status !== ReportStatus.PENDING_SM_REVIEW) {
          throw new BadRequestException('Report is not pending SM review');
        }
        if (report.raisedById === actor.id) {
          throw new BadRequestException('Cannot review a report you raised yourself');
        }

        let smReview = await smReviewRepo.findOne({
          where: { reportId: report.id },
        });
        if (!smReview) {
          smReview = smReviewRepo.create({ reportId: report.id });
        } else {
          smReview.reportId = report.id;
        }
        Object.assign(smReview, {
          smId: actor.id,
          loopholeNote: dto.loopholeNote,
          decisionNote: dto.decisionNote,
          biasedFlag: dto.biasedFlag ?? false,
          forwardedToGm: dto.forwardToGm,
        });
        await smReviewRepo.save(smReview);
        report.smReview = smReview;

        if (report.inspectionDetail) {
          const numericFields = ['costEstimate', 'timeEstimateHours', 'lossAmount'];
          let changed = false;
          const newLogs: any[] = [];

          for (const field of numericFields) {
            if (dto[field] !== undefined) {
              const oldVal = (report.inspectionDetail as any)[field];
              const newVal = dto[field];
              const oldNum = oldVal != null ? Number(oldVal) : null;
              const newNum = newVal != null ? Number(newVal) : null;
              if (oldNum !== newNum) {
                newLogs.push(auditRepo.create({
                  reportId: report.id,
                  actorId: actor.id,
                  actorRole: actor.role,
                  actionType: AuditActionType.FIELD_EDIT,
                  fieldName: field,
                  oldValue: String(oldVal ?? ''),
                  newValue: String(newVal ?? ''),
                  note: `Senior Manager edited ${field} during review`,
                }));
                (report.inspectionDetail as any)[field] = newVal;
                changed = true;
              }
            }
          }

          if (dto.rejectionStageCosts !== undefined) {
            const oldVal = report.inspectionDetail.rejectionStageCosts;
            const newVal = dto.rejectionStageCosts;
            const oldStr = oldVal != null ? JSON.stringify(oldVal) : '';
            const newStr = newVal != null ? JSON.stringify(newVal) : '';
            if (oldStr !== newStr) {
              newLogs.push(auditRepo.create({
                reportId: report.id,
                actorId: actor.id,
                actorRole: actor.role,
                actionType: AuditActionType.FIELD_EDIT,
                fieldName: 'rejectionStageCosts',
                oldValue: oldStr,
                newValue: newStr,
                note: `Senior Manager edited rejectionStageCosts during review`,
              }));
              report.inspectionDetail.rejectionStageCosts = newVal;
              report.rejectionStageCosts = newVal;
              changed = true;
            }
          }

          if (newLogs.length > 0) {
            await auditRepo.save(newLogs);
          }

          if (changed) {
            await inspectionRepo.save(report.inspectionDetail);
          }
        }

        from = report.status;
        report.status = dto.forwardToGm ? ReportStatus.PENDING_GM_APPROVAL : ReportStatus.REJECTED;
        await reportsRepo.save(report);
        await this.logStatusChange(report.id, actor, from, report.status, dto.decisionNote, manager);

        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;
        if (report.smReview) delete (report.smReview as any).report;
        if (report.gmApproval) delete (report.gmApproval as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] SM Review - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] SM Review - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit event outside the transaction boundary
    this.logger.log(`[FLOW_DIAGNOSTICS] SM Review - Event emitted (emitStatusChange)`);
    this.emitStatusChange(result, from, actor, dto.forwardToGm ? 'Senior Manager Review Approved' : 'Senior Manager Review Rejected', dto.decisionNote);
    return result;
  }

  async gmApprove(reportId: string, dto: GmApproveDto, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve endpoint entered. ReportId: ${reportId}`);
    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;
    let isApproved = false;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const gmApprovalRepo = manager.getRepository(GmApproval);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        if (this.getReportFlowType(report) === FlowType.TYPE_2) {
          throw new ForbiddenException('General Manager approval is not available for TYPE_2 reports');
        }

        if (report.status !== ReportStatus.PENDING_GM_APPROVAL) {
          throw new BadRequestException('Report is not pending GM approval');
        }

        let gmApproval = await gmApprovalRepo.findOne({
          where: { reportId: report.id },
        });
        if (!gmApproval) {
          gmApproval = gmApprovalRepo.create({ reportId: report.id });
        } else {
          gmApproval.reportId = report.id;
        }
        Object.assign(gmApproval, {
          gmId: actor.id,
          approved: dto.approved,
          remarks: dto.remarks,
          budgetApproved: dto.budgetApproved,
          messageToSm: dto.messageToSm,
        });
        await gmApprovalRepo.save(gmApproval);
        report.gmApproval = gmApproval;

        from = report.status;
        report.status = dto.approved ? ReportStatus.APPROVED : ReportStatus.REJECTED;
        isApproved = dto.approved;
        if (isApproved) {
          console.log('[DEBUG-GM-APPROVE] Status set to APPROVED, emitting event for report:', report.reportNumber);
        }
        await reportsRepo.save(report);
        await this.logStatusChange(report.id, actor, from, report.status, dto.remarks, manager);

        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;
        if (report.smReview) delete (report.smReview as any).report;
        if (report.gmApproval) delete (report.gmApproval as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] GM Approve - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit event outside the transaction boundary
    this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve - Event emitted (emitStatusChange)`);
    this.emitStatusChange(result, from, actor, dto.approved ? 'General Manager Approved' : 'General Manager Rejected', dto.remarks, dto.messageToSm);

    if (isApproved && result.inspectionDetail) {
      if (result.inspectionDetail.responsibleParty === ResponsibleParty.OPERATOR) {
        this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve - Event emitted (report.approved.operator_fault)`);
        this.events.emit('report.approved.operator_fault', { report: result, gmId: actor.id });
      } else if (result.inspectionDetail.responsibleParty === ResponsibleParty.VENDOR) {
        this.logger.log(`[FLOW_DIAGNOSTICS] GM Approve - Event emitted (report.approved.vendor_fault)`);
        this.events.emit('report.approved.vendor_fault', { report: result, gmId: actor.id });
      }
    }

    return result;
  }

  async seniorApprove(reportId: string, dto: SeniorApproveDto, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] Senior Approve endpoint entered. ReportId: ${reportId}`);
    if (actor.role !== Role.SENIOR_APPROVER) {
      throw new ForbiddenException('Only Senior Approver can perform this action');
    }

    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;
    let isApproved = false;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] Senior Approve - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const seniorApprovalRepo = manager.getRepository(SeniorApproval);
        const auditRepo = manager.getRepository(AuditLog);
        const inspectionRepo = manager.getRepository(InspectionDetail);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        if (this.getReportFlowType(report) !== FlowType.TYPE_2) {
          throw new ForbiddenException('Senior Approver cannot act on TYPE_1 reports');
        }

        if (report.status !== ReportStatus.PENDING_SENIOR_APPROVAL) {
          throw new BadRequestException('Report is not pending senior approval');
        }

        if (report.inspectionDetail) {
          const numericFields = ['costEstimate', 'timeEstimateHours', 'lossAmount'];
          let changed = false;
          let costEstimateExplicitlySet = false;
          let stageCostsChanged = false;
          const newLogs: any[] = [];

          for (const field of numericFields) {
            if ((dto as any)[field] !== undefined) {
              const oldVal = (report.inspectionDetail as any)[field];
              const newVal = (dto as any)[field];
              const oldNum = oldVal != null ? Number(oldVal) : null;
              const newNum = newVal != null ? Number(newVal) : null;
              if (oldNum !== newNum) {
                newLogs.push(auditRepo.create({
                  reportId: report.id,
                  actorId: actor.id,
                  actorRole: actor.role,
                  actionType: AuditActionType.FIELD_EDIT,
                  fieldName: field,
                  oldValue: String(oldVal ?? ''),
                  newValue: String(newVal ?? ''),
                  note: `Senior Approver edited ${field} during approval`,
                }));
                (report.inspectionDetail as any)[field] = newVal;
                if (field === 'costEstimate') costEstimateExplicitlySet = true;
                changed = true;
              }
            }
          }

          if (dto.rejectionStageCosts !== undefined) {
            const oldVal = report.inspectionDetail.rejectionStageCosts;
            const newVal = dto.rejectionStageCosts;
            const oldStr = oldVal != null ? JSON.stringify(oldVal) : '';
            const newStr = newVal != null ? JSON.stringify(newVal) : '';
            if (oldStr !== newStr) {
              newLogs.push(auditRepo.create({
                reportId: report.id,
                actorId: actor.id,
                actorRole: actor.role,
                actionType: AuditActionType.FIELD_EDIT,
                fieldName: 'rejectionStageCosts',
                oldValue: oldStr,
                newValue: newStr,
                note: `Senior Approver edited rejectionStageCosts during approval`,
              }));
              report.inspectionDetail.rejectionStageCosts = newVal;
              report.rejectionStageCosts = newVal;
              stageCostsChanged = true;
              changed = true;
            }
          }

          if (stageCostsChanged && !costEstimateExplicitlySet) {
            report.inspectionDetail.costEstimate = calculateTotalCost(report);
            changed = true;
          }

          if (newLogs.length > 0) {
            await auditRepo.save(newLogs);
          }

          if (changed) {
            await inspectionRepo.save(report.inspectionDetail);
          }
        }

        let seniorApproval = await seniorApprovalRepo.findOne({
          where: { reportId: report.id },
        });
        if (!seniorApproval) {
          seniorApproval = seniorApprovalRepo.create({ reportId: report.id });
        } else {
          seniorApproval.reportId = report.id;
        }
        Object.assign(seniorApproval, {
          approverId: actor.id,
          approved: dto.approved,
          loopholeNote: dto.loopholeNote,
          decisionNote: dto.decisionNote,
          biasedFlag: dto.biasedFlag ?? false,
          remarks: dto.remarks ?? null,
        });
        await seniorApprovalRepo.save(seniorApproval);
        (report as any).seniorApproval = seniorApproval;

        from = report.status;
        report.status = dto.approved ? ReportStatus.APPROVED : ReportStatus.REJECTED;
        isApproved = dto.approved;
        await reportsRepo.save(report);
        await this.logStatusChange(
          report.id,
          actor,
          from,
          report.status,
          dto.remarks || dto.decisionNote,
          manager,
        );

        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;
        if (report.smReview) delete (report.smReview as any).report;
        if (report.gmApproval) delete (report.gmApproval as any).report;
        if ((report as any).seniorApproval) delete (report as any).seniorApproval.report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] Senior Approve - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] Senior Approve - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit the same post-commit events as GM approval
    this.emitStatusChange(
      result,
      from,
      actor,
      dto.approved ? 'Senior Approver Approved' : 'Senior Approver Rejected',
      dto.remarks || dto.decisionNote,
    );

    if (isApproved && result.inspectionDetail) {
      if (result.inspectionDetail.responsibleParty === ResponsibleParty.OPERATOR) {
        this.events.emit('report.approved.operator_fault', { report: result, gmId: actor.id });
      } else if (result.inspectionDetail.responsibleParty === ResponsibleParty.VENDOR) {
        this.events.emit('report.approved.vendor_fault', { report: result, gmId: actor.id });
      }
    }

    return result;
  }

  async editFields(
    reportId: string,
    fields: { field: string; value: any }[],
    actor: ActingUser,
  ): Promise<DefectReport> {
    this.logger.log(`[FLOW_DIAGNOSTICS] EditFields batch entered. ReportId: ${reportId}, FieldsCount: ${fields?.length}`);
    if (!fields || fields.length === 0) {
      const existing = await this.reportsRepo.findOne({
        where: { id: reportId },
        relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
      });
      if (!existing) throw new NotFoundException('Defect report not found');
      return existing;
    }

    let result: DefectReport;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] EditFields - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const inspectionRepo = manager.getRepository(InspectionDetail);
        const auditRepo = manager.getRepository(AuditLog);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['raisedBy', 'inspectionDetail', 'smReview', 'gmApproval', 'componentIssues'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        const smAllowedFields = [
          'defectDescription',
          'stageOfFailure',
          'errorType',
          'rootCause',
          'decision',
          'loopholeNote',
          'costEstimate',
          'timeEstimateHours',
          'lossAmount',
          'decisionNote',
          'rejectionStageCosts',
          'componentName',
          'errorTypeName',
        ];

        const gmAllowedFields = ['costEstimate', 'stageOfFailure', 'rejectionStageCosts', 'lossAmount', 'componentName', 'errorTypeName'];
        const accountsAllowedFields = ['materialCost', 'labourCost', 'otherCost', 'lossAmount', 'costRemarks', 'costEstimate', 'rejectionStageCosts', 'componentName', 'errorTypeName'];
        const seniorApproverAllowedFields = [
          'scNo',
          'poNo',
          'scOrPoNo',
          'productId',
          'componentName',
          'errorTypeName',
          'partNumber',
          'batchNumber',
          'quantity',
          'stageOfFailure',
          'defectDescription',
          'reworkDescription',
          'inspectionType',
          'rejectionProcessTemplate',
          'rejectionFailedStage',
          'rejectionStageCosts',
          'rejectionDescription',
          'errorType',
          'rootCause',
          'responsibleParty',
          'responsibleId',
          'decision',
          'alternativeNote',
          'costEstimate',
          'materialCost',
          'labourCost',
          'otherCost',
          'costRemarks',
          'timeEstimateHours',
          'lossAmount',
          'dcNumber',
        ];
        const protectedFields = [
          'id',
          'reportNumber',
          'status',
          'flowType',
          'raisedById',
          'raisedByRole',
          'componentsIssued',
          'componentsIssuedById',
          'componentsIssuedAt',
          'createdAt',
          'updatedAt',
        ];

        const reportFlowType = this.getReportFlowType(report);

        if (
          actor.role !== Role.SENIOR_MANAGER &&
          actor.role !== Role.GENERAL_MANAGER &&
          actor.role !== Role.ACCOUNTS &&
          actor.role !== Role.SENIOR_APPROVER &&
          actor.role !== Role.ADMIN
        ) {
          throw new BadRequestException('Only Admin, Senior Manager, General Manager, Senior Approver, or Accounts can edit report data');
        }

        if (
          reportFlowType === FlowType.TYPE_2 &&
          (actor.role === Role.SENIOR_MANAGER || actor.role === Role.GENERAL_MANAGER)
        ) {
          throw new ForbiddenException(`${actor.role} cannot edit TYPE_2 reports`);
        }

        if (actor.role === Role.SENIOR_APPROVER) {
          if (reportFlowType !== FlowType.TYPE_2) {
            throw new ForbiddenException('Senior Approver cannot edit TYPE_1 reports');
          }
          if (report.status !== ReportStatus.PENDING_SENIOR_APPROVAL) {
            throw new BadRequestException('Senior Approver can only edit TYPE_2 reports that are pending senior approval');
          }
        }

        if (actor.role === Role.GENERAL_MANAGER && report.status !== ReportStatus.PENDING_GM_APPROVAL) {
          throw new BadRequestException('General Manager can only edit reports pending GM approval');
        }

        if (actor.role === Role.ACCOUNTS) {
          const allowedAccountsStatuses = [
            ReportStatus.PENDING_ACCOUNTS_REVIEW,
            ReportStatus.ACCOUNTS_DRAFT,
          ];
          if (!allowedAccountsStatuses.includes(report.status as any)) {
            throw new BadRequestException('Accounts can only edit reports that are pending accounts review or accounts draft');
          }
        }

        const inspectFields = ['costEstimate', 'timeEstimateHours', 'lossAmount'];
        const accountsFields = ['materialCost', 'labourCost', 'otherCost', 'costRemarks'];
        const costCalculationFields = ['materialCost', 'labourCost', 'otherCost', 'rejectionStageCosts', 'rejectionFailedStage', 'rejectionProcessTemplate'];

        let reportModified = false;
        let inspectionModified = false;
        let costEstimateExplicitlySet = false;
        let anyCostFieldsModified = false;

        const auditEntries: AuditLog[] = [];

        for (const item of fields) {
          const field = item.field;
          const newValue = item.value != null ? String(item.value) : '';

          if (field === 'status') {
            throw new BadRequestException('Status cannot be manually edited through editField. Use transitionStatus instead.');
          }

          if (field === 'flowType') {
            throw new BadRequestException('flowType is immutable and cannot be edited.');
          }

          if (protectedFields.includes(field) && actor.role !== Role.ADMIN) {
            throw new BadRequestException(`Field '${field}' cannot be edited`);
          }

          if (actor.role === Role.SENIOR_APPROVER && !seniorApproverAllowedFields.includes(field)) {
            throw new BadRequestException(`Senior Approver cannot edit field '${field}'`);
          }

          if (actor.role === Role.SENIOR_MANAGER && !smAllowedFields.includes(field)) {
            throw new BadRequestException('Senior Manager cannot edit this field');
          }

          if (actor.role === Role.GENERAL_MANAGER && !gmAllowedFields.includes(field)) {
            throw new BadRequestException('General Manager can only edit costEstimate, stageOfFailure, rejectionStageCosts, lossAmount, componentName, or errorTypeName');
          }

          if (actor.role === Role.ACCOUNTS && !accountsAllowedFields.includes(field)) {
            throw new BadRequestException('Accounts can only edit materialCost, labourCost, otherCost, lossAmount, costRemarks, costEstimate, rejectionStageCosts, componentName, or errorTypeName');
          }

          if (costCalculationFields.includes(field)) {
            anyCostFieldsModified = true;
          }

          let oldValue: any;

          if (accountsFields.includes(field)) {
            if (report.inspectionDetail) {
              oldValue = (report.inspectionDetail as any)[field];
              if (field === 'costRemarks') {
                report.inspectionDetail.costRemarks = newValue;
              } else {
                (report.inspectionDetail as any)[field] = Number(newValue);
              }
              inspectionModified = true;
            } else if (actor.role === Role.ADMIN || actor.role === Role.SENIOR_APPROVER) {
              report.inspectionDetail = inspectionRepo.create({ reportId: report.id });
              if (field === 'costRemarks') {
                report.inspectionDetail.costRemarks = newValue;
              } else {
                (report.inspectionDetail as any)[field] = Number(newValue);
              }
              inspectionModified = true;
            } else {
              throw new BadRequestException('Cannot edit cost because report has not been inspected');
            }
          } else if (inspectFields.includes(field)) {
            if (report.inspectionDetail) {
              oldValue = (report.inspectionDetail as any)[field];
              (report.inspectionDetail as any)[field] = Number(newValue);
              if (field === 'costEstimate') {
                costEstimateExplicitlySet = true;
              }
              inspectionModified = true;
            } else if (actor.role === Role.ADMIN || actor.role === Role.SENIOR_APPROVER) {
              report.inspectionDetail = inspectionRepo.create({ reportId: report.id });
              (report.inspectionDetail as any)[field] = Number(newValue);
              if (field === 'costEstimate') {
                costEstimateExplicitlySet = true;
              }
              inspectionModified = true;
            } else {
              throw new BadRequestException('Cannot edit cost or loss because report has not been inspected');
            }
          } else if (field === 'rejectionStageCosts') {
            oldValue = report.rejectionStageCosts;
            const parsed = typeof item.value === 'string' ? JSON.parse(item.value) : item.value;
            report.rejectionStageCosts = parsed;
            reportModified = true;

            if (report.inspectionDetail) {
              report.inspectionDetail.rejectionStageCosts = parsed;
              inspectionModified = true;
            }
          } else if (field === 'quantity') {
            oldValue = report.quantity;
            report.quantity = Number(newValue);
            reportModified = true;
          } else {
            const reportFields = [
              'scNo',
              'poNo',
              'scOrPoNo',
              'productId',
              'componentName',
              'errorTypeName',
              'partNumber',
              'batchNumber',
              'stageOfFailure',
              'defectDescription',
              'reworkDescription',
              'inspectionType',
              'rejectionProcessTemplate',
              'rejectionFailedStage',
              'rejectionDescription',
            ];
            const inspectionStringFields = [
              'errorType',
              'rootCause',
              'responsibleParty',
              'responsibleId',
              'decision',
              'alternativeNote',
              'reworkDescription',
              'rejectionProcessTemplate',
              'rejectionFailedStage',
              'rejectionDescription',
              'dcNumber',
            ];
            oldValue = (report as any)[field];
            if (field in report || (actor.role === Role.SENIOR_APPROVER && reportFields.includes(field))) {
              (report as any)[field] = newValue;
              reportModified = true;
            }
            if (report.inspectionDetail) {
              if (field === 'errorTypeName') {
                if (oldValue === undefined) oldValue = report.inspectionDetail.errorType;
                report.inspectionDetail.errorType = newValue;
                inspectionModified = true;
              } else if (
                field in report.inspectionDetail ||
                (actor.role === Role.SENIOR_APPROVER && inspectionStringFields.includes(field))
              ) {
                if (oldValue === undefined) oldValue = (report.inspectionDetail as any)[field];
                (report.inspectionDetail as any)[field] = newValue;
                inspectionModified = true;
              }
            } else if (actor.role === Role.SENIOR_APPROVER && inspectionStringFields.includes(field)) {
              report.inspectionDetail = inspectionRepo.create({ reportId: report.id });
              (report.inspectionDetail as any)[field] = newValue;
              inspectionModified = true;
            }
          }

          auditEntries.push(
            auditRepo.create({
              reportId: report.id,
              actorId: actor.id,
              actorRole: actor.role,
              actionType: AuditActionType.FIELD_EDIT,
              fieldName: field,
              oldValue: typeof oldValue === 'object' ? JSON.stringify(oldValue) : String(oldValue ?? ''),
              newValue: typeof item.value === 'object' ? JSON.stringify(item.value) : String(item.value ?? ''),
              note: `Field '${field}' updated by ${actor.role}`,
            }),
          );
        }

        if (anyCostFieldsModified && !costEstimateExplicitlySet && report.inspectionDetail) {
          const newCalculatedTotal = calculateTotalCost(report);
          report.inspectionDetail.costEstimate = newCalculatedTotal;
          inspectionModified = true;
        }

        if (reportModified) {
          await reportsRepo.save(report);
        }

        if (inspectionModified && report.inspectionDetail) {
          await inspectionRepo.save(report.inspectionDetail);
        }

        if (auditEntries.length > 0) {
          await auditRepo.save(auditEntries);
        }

        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;
        if (report.smReview) delete (report.smReview as any).report;
        if (report.gmApproval) delete (report.gmApproval as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] EditFields - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] EditFields - Transaction rolled back: ${error.message}`);
      throw error;
    }

    return result;
  }

  async editField(
    reportId: string,
    field: string,
    newValue: string,
    actor: ActingUser,
  ) {
    return this.editFields(reportId, [{ field, value: newValue }], actor);
  }

  async transitionStatus(reportId: string, newStatus: ReportStatus, note: string, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] TransitionStatus endpoint entered. ReportId: ${reportId}, newStatus: ${newStatus}`);
    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] TransitionStatus - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['inspectionDetail'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');
        
        // Workflow State Machine rules separated by flowType
        if (actor.role === Role.SENIOR_APPROVER) {
          throw new ForbiddenException('Senior Approver cannot use generic status transitions');
        }

        const reportFlowType = this.getReportFlowType(report);
        if (
          reportFlowType === FlowType.TYPE_2 &&
          (actor.role === Role.SENIOR_MANAGER || actor.role === Role.GENERAL_MANAGER)
        ) {
          throw new ForbiddenException(`${actor.role} cannot transition TYPE_2 reports`);
        }

        const validTransitions =
          reportFlowType === FlowType.TYPE_2 ? VALID_TRANSITIONS_TYPE_2 : VALID_TRANSITIONS_TYPE_1;

        if (actor.role === Role.ACCOUNTS) {
          const expectedSubmitTarget =
            reportFlowType === FlowType.TYPE_2
              ? ReportStatus.PENDING_SENIOR_APPROVAL
              : ReportStatus.PENDING_SM_REVIEW;
          if (
            (report.status !== ReportStatus.PENDING_ACCOUNTS_REVIEW && report.status !== ReportStatus.ACCOUNTS_DRAFT) ||
            (newStatus !== expectedSubmitTarget && newStatus !== ReportStatus.ACCOUNTS_DRAFT)
          ) {
            throw new BadRequestException(
              `Accounts can only submit reports pending accounts review or accounts draft to ${expectedSubmitTarget} or accounts draft.`,
            );
          }

          const insp = report.inspectionDetail;
          if (!insp) {
            throw new BadRequestException('Inspection details are missing. Cannot proceed.');
          }

          if (newStatus === expectedSubmitTarget) {
            if (insp.materialCost == null || insp.labourCost == null || insp.lossAmount == null || insp.costEstimate == null) {
              throw new BadRequestException('materialCost, labourCost, lossAmount, and costEstimate are required before submitting.');
            }
          }
        }

        if (newStatus === ReportStatus.APPROVED) {
          throw new ForbiddenException('GM approval must be performed through the designated approval endpoint');
        }

        const allowedNext = validTransitions[report.status];
        if (!allowedNext || !allowedNext.includes(newStatus)) {
          throw new BadRequestException(`Invalid transition from ${report.status} to ${newStatus}`);
        }

        from = report.status;
        report.status = newStatus;
        
        await reportsRepo.save(report);
        await this.logStatusChange(report.id, actor, from, report.status, note || 'Status updated', manager);
        
        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] TransitionStatus - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] TransitionStatus - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit event outside the transaction boundary
    this.logger.log(`[FLOW_DIAGNOSTICS] TransitionStatus - Event emitted (emitStatusChange)`);
    this.emitStatusChange(result, from, actor, 'Status updated', note);
    
    return result;
  }

  async issueComponents(reportId: string, dto: { remarks: string; components?: any[]; issuedToId?: string }, actor: ActingUser) {
    this.logger.log(`[FLOW_DIAGNOSTICS] IssueComponents endpoint entered. ReportId: ${reportId}`);
    let result: DefectReport;
    let from: ReportStatus | undefined = undefined;
    let savedIssueId: string | undefined = undefined;
    let resolvedIssuedToId: string | null = null;
    const issueRemarks = dto.remarks || '';
    const auditNote = issueRemarks || 'Components were issued by the Store Manager.';

    try {
      this.logger.log(`[FLOW_DIAGNOSTICS] IssueComponents - Database transaction started`);
      result = await this.reportsRepo.manager.transaction(async (manager) => {
        const reportsRepo = manager.getRepository(DefectReport);
        const auditRepo = manager.getRepository(AuditLog);
        const issueRepo = manager.getRepository(ComponentIssue);

        const report = await reportsRepo.findOne({
          where: { id: reportId },
          relations: ['inspectionDetail'],
          relationLoadStrategy: 'query',
          lock: { mode: 'pessimistic_write' },
        });
        if (!report) throw new NotFoundException('Defect report not found');

        if (report.status !== ReportStatus.APPROVED) {
          throw new BadRequestException('Report must be APPROVED before components can be issued.');
        }

        if (report.componentsIssued) {
          throw new BadRequestException('Components have already been issued for this report.');
        }

        const rawIssuedToId = dto.issuedToId || report.raisedById || null;
        resolvedIssuedToId = rawIssuedToId && UUID_REGEX.test(rawIssuedToId) ? rawIssuedToId : null;

        const componentsToIssue =
          dto.components && dto.components.length > 0
            ? dto.components
            : [
                {
                  componentId: report.componentName || '',
                  componentName: report.componentName || 'N/A',
                  qty: report.quantity || 1,
                  source: 'ECR_STORE',
                },
              ];

        const savedIssue = await issueRepo.save(
          issueRepo.create({
            reportId: report.id,
            storeManagerId: actor.id,
            issuedToId: resolvedIssuedToId as any,
            components: componentsToIssue,
            remarks: issueRemarks,
          }),
        );
        savedIssueId = savedIssue?.id;

        from = report.status;
        report.componentsIssued = true;
        report.componentsIssuedById = actor.id;
        report.componentsIssuedAt = new Date();
        report.issueRemarks = issueRemarks;
        report.status = ReportStatus.COMPONENTS_ISSUED;

        await reportsRepo.save(report);

        await auditRepo.save(
          auditRepo.create({
            reportId: report.id,
            actorId: actor.id,
            actorRole: actor.role,
            actionType: AuditActionType.COMPONENT_ISSUED,
            fromStatus: from,
            toStatus: report.status,
            note: auditNote,
          }),
        );

        // Break circular references for json serialization
        if (report.inspectionDetail) delete (report.inspectionDetail as any).report;

        return report;
      });
      this.logger.log(`[FLOW_DIAGNOSTICS] IssueComponents - Transaction committed`);
    } catch (error: any) {
      this.logger.error(`[FLOW_DIAGNOSTICS] IssueComponents - Transaction rolled back: ${error.message}`);
      throw error;
    }

    // Emit events outside the transaction boundary
    this.logger.log(`[FLOW_DIAGNOSTICS] IssueComponents - Events emitted (emitStatusChange${resolvedIssuedToId ? ' & component.issued' : ''})`);
    this.emitStatusChange(result, from, actor, 'Components Issued', auditNote);
    if (resolvedIssuedToId) {
      this.events.emit('component.issued', {
        issueId: savedIssueId,
        reportId: result.id,
        reportNumber: result.reportNumber,
        issuedToId: resolvedIssuedToId,
        actor,
        remarks: auditNote,
      });
    }

    return result;
  }
}
