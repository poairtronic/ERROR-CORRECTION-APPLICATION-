import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { validate } from 'class-validator';
import { DefectReportsWorkflowService } from './defect-reports-workflow.service';
import { DefectReportsMutationService } from './defect-reports-mutation.service';
import { DefectReportsImageService } from './defect-reports-image.service';
import { DefectReportsController } from './defect-reports.controller';
import { DefectReport } from './defect-report.entity';
import { InspectionDetail } from '../inspection/inspection-detail.entity';
import { SmReview } from '../sm-review/sm-review.entity';
import { GmApproval } from '../gm-approval/gm-approval.entity';
import { SeniorApproval } from '../senior-approval/senior-approval.entity';
import { AuditLog, AuditActionType } from '../audit-log/audit-log.entity';
import { ComponentIssue } from '../component-issue/component-issue.entity';
import { ReportSequence } from './report-sequence.entity';
import { AppSettings } from '../app-settings/app-settings.entity';
import { AppSettingsAuditLog } from '../app-settings/app-settings-audit-log.entity';
import { AppSettingsService } from '../app-settings/app-settings.service';
import { AppSettingsController } from '../app-settings/app-settings.controller';
import { InternalService } from '../internal/internal.service';
import { StatusNotificationHandler } from '../notifications/handlers/status-notification.handler';
import { NotificationsService } from '../notifications/notifications.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { Role } from '../common/enums/role.enum';
import { FlowType, RaisedByRole, ReportStatus, ResponsibleParty } from '../common/enums/report-status.enum';
import { ROLES_KEY } from '../common/decorators/roles.decorator';

function makeInMemoryWorkflowHarness(initialReport: Partial<DefectReport>) {
  const report: any = {
    id: 'rpt-1',
    reportNumber: 'AGIPL-2026-ERR-00001',
    flowType: FlowType.TYPE_1,
    status: ReportStatus.PENDING_ACCOUNTS_REVIEW,
    raisedById: 'insp-1',
    raisedByRole: RaisedByRole.INSPECTOR,
    quantity: 1,
    componentName: 'Micrometer',
    defectDescription: 'Initial defect',
    inspectionDetail: {
      id: 'insp-1',
      reportId: 'rpt-1',
      inspectorId: 'insp-1',
      responsibleParty: ResponsibleParty.OPERATOR,
      responsibleId: 'op-1',
      materialCost: 100,
      labourCost: 50,
      otherCost: 25,
      lossAmount: 200,
      costEstimate: 175,
    },
    ...initialReport,
  };

  const auditLogs: any[] = [];
  const savedSeniorApprovals: any[] = [];
  const savedSmReviews: any[] = [];
  const savedGmApprovals: any[] = [];
  const savedIssues: any[] = [];
  const events = { emit: jest.fn() };
  const componentIssueService = { issueComponents: jest.fn().mockResolvedValue({ id: 'iss-1' }) };

  const repoMap = new Map<any, any>();
  const makeRepo = (store?: any[]) => ({
    findOne: jest.fn().mockImplementation(async () => report),
    save: jest.fn().mockImplementation(async (val: any) => {
      if (store) {
        if (Array.isArray(val)) store.push(...val);
        else store.push(val);
      }
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  });

  const reportsMgrRepo = makeRepo();
  const inspectionMgrRepo = {
    findOne: jest.fn().mockImplementation(async () => report.inspectionDetail),
    save: jest.fn().mockImplementation(async (val: any) => {
      report.inspectionDetail = val;
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };
  const smReviewMgrRepo = {
    findOne: jest.fn().mockImplementation(async () => savedSmReviews[0] || null),
    save: jest.fn().mockImplementation(async (val: any) => {
      savedSmReviews[0] = val;
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };
  const gmApprovalMgrRepo = {
    findOne: jest.fn().mockImplementation(async () => savedGmApprovals[0] || null),
    save: jest.fn().mockImplementation(async (val: any) => {
      savedGmApprovals[0] = val;
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };
  const seniorApprovalMgrRepo = {
    findOne: jest.fn().mockImplementation(async () => savedSeniorApprovals[0] || null),
    save: jest.fn().mockImplementation(async (val: any) => {
      savedSeniorApprovals[0] = val;
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };
  const auditMgrRepo = {
    save: jest.fn().mockImplementation(async (val: any) => {
      if (Array.isArray(val)) auditLogs.push(...val);
      else auditLogs.push(val);
      return val;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };
  const issueMgrRepo = {
    save: jest.fn().mockImplementation(async (val: any) => {
      const saved = { ...val, id: val.id || `issue-${savedIssues.length + 1}` };
      savedIssues.push(saved);
      return saved;
    }),
    create: jest.fn().mockImplementation((val: any) => ({ ...val })),
  };

  repoMap.set(DefectReport, reportsMgrRepo);
  repoMap.set(InspectionDetail, inspectionMgrRepo);
  repoMap.set(SmReview, smReviewMgrRepo);
  repoMap.set(GmApproval, gmApprovalMgrRepo);
  repoMap.set(SeniorApproval, seniorApprovalMgrRepo);
  repoMap.set(AuditLog, auditMgrRepo);
  repoMap.set(ComponentIssue, issueMgrRepo);

  const mockManager = {
    getRepository: jest.fn().mockImplementation((entity: any) => repoMap.get(entity)),
  };
  const reportsRepo: any = {
    findOne: reportsMgrRepo.findOne,
    manager: {
      transaction: jest.fn().mockImplementation(async (cb: any) => cb(mockManager)),
      getRepository: mockManager.getRepository,
    },
  };

  const service = new DefectReportsWorkflowService(
    reportsRepo,
    inspectionMgrRepo as any,
    smReviewMgrRepo as any,
    gmApprovalMgrRepo as any,
    auditMgrRepo as any,
    events as any,
    componentIssueService as any,
  );

  return { service, report, auditLogs, savedSeniorApprovals, savedSmReviews, savedGmApprovals, savedIssues, events, componentIssueService };
}

describe('Dual-Approval Flow (Phase 2)', () => {
  describe('AppSettingsService & Controller RBAC', () => {
    it('allows all logged-in users to GET settings and restricts PATCH/audit-logs to ADMIN', () => {
      const getRoles = Reflect.getMetadata(ROLES_KEY, AppSettingsController.prototype.getSettings);
      const patchRoles = Reflect.getMetadata(ROLES_KEY, AppSettingsController.prototype.updateSettings);
      const auditRoles = Reflect.getMetadata(ROLES_KEY, AppSettingsController.prototype.getAuditLogs);

      expect(getRoles).toBeUndefined();
      expect(patchRoles).toEqual([Role.ADMIN]);
      expect(auditRoles).toEqual([Role.ADMIN]);
    });

    it('writes an audit log entry whenever activeFlowType is updated', async () => {
      const settingsRow: any = { id: 1, activeFlowType: FlowType.TYPE_1, updatedById: null };
      const audits: any[] = [];
      const settingsMgrRepo = {
        findOne: jest.fn().mockResolvedValue(settingsRow),
        create: jest.fn((v) => ({ ...v })),
        save: jest.fn(async (v) => Object.assign(settingsRow, v)),
      };
      const auditMgrRepo = {
        create: jest.fn((v) => ({ ...v })),
        save: jest.fn(async (v) => {
          audits.push(v);
          return v;
        }),
      };
      const repo: any = {
        findOne: settingsMgrRepo.findOne,
        create: settingsMgrRepo.create,
        manager: {
          transaction: jest.fn((cb: any) =>
            cb({
              getRepository: (e: any) => (e === AppSettings ? settingsMgrRepo : auditMgrRepo),
            }),
          ),
        },
      };
      const service = new AppSettingsService(repo, auditMgrRepo as any);
      const updated = await service.updateActiveFlowType(
        { activeFlowType: FlowType.TYPE_2 },
        { id: 'admin-1', role: Role.ADMIN },
      );

      expect(updated.activeFlowType).toBe(FlowType.TYPE_2);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        settingKey: 'activeFlowType',
        oldValue: FlowType.TYPE_1,
        newValue: FlowType.TYPE_2,
        changedById: 'admin-1',
        changedByRole: Role.ADMIN,
      });
    });
  });

  describe('Server-side flowType stamping & SM shortcut block', () => {
    const buildMutationHarness = (activeFlow: FlowType) => {
      const state = { activeFlowType: activeFlow };
      const createdReports: any[] = [];
      const seq = { id: 'AGIPL', lastValue: 0 };
      const reportsRepo: any = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((v: any) => ({ ...v })),
        save: jest.fn(async (v: any) => {
          const saved = { ...v, id: v.id || `rpt-${createdReports.length + 1}` };
          createdReports.push(saved);
          return saved;
        }),
      };
      const inspRepo: any = {
        create: jest.fn((v: any) => ({ ...v })),
        save: jest.fn(async (v: any) => v),
      };
      const smRepo: any = {
        create: jest.fn((v: any) => ({ ...v })),
        save: jest.fn(async (v: any) => v),
      };
      const settingsRepo: any = {
        findOne: jest.fn(async () => ({ id: 1, activeFlowType: state.activeFlowType })),
      };
      const mgr = {
        findOne: jest.fn(async (entity: any) => (entity === ReportSequence ? seq : null)),
        create: jest.fn((_e: any, v: any) => ({ ...v })),
        save: jest.fn(async (v: any) => v),
        getRepository: jest.fn((entity: any) => {
          if (entity === DefectReport) return reportsRepo;
          if (entity === InspectionDetail) return inspRepo;
          if (entity === SmReview) return smRepo;
          if (entity === AppSettings) return settingsRepo;
          return reportsRepo;
        }),
      };
      reportsRepo.manager = { transaction: jest.fn((cb: any) => cb(mgr)) };
      const workflowService = { logStatusChange: jest.fn(), emitStatusChange: jest.fn() };
      const service = new DefectReportsMutationService(
        reportsRepo,
        inspRepo,
        smRepo,
        {} as any,
        {} as any,
        { emit: jest.fn() } as any,
        workflowService as any,
      );
      return { service, state, reportsRepo, createdReports, workflowService };
    };

    it('stamps flowType server-side for UI submit and draft, and preserves it when switching activeFlowType mid-report', async () => {
      const h = buildMutationHarness(FlowType.TYPE_2);
      const draft = await h.service.create(
        { scOrPoNo: 'SC-1/PO-1', stageOfFailure: 'S1', defectDescription: 'D1', isDraft: true } as any,
        { id: 'op-1', role: Role.OPERATOR } as any,
      );
      expect(draft.flowType).toBe(FlowType.TYPE_2);
      expect(draft.status).toBe(ReportStatus.DRAFT);

      // Admin flips global setting back to TYPE_1 mid-report
      h.state.activeFlowType = FlowType.TYPE_1;

      // Submit previously created TYPE_2 draft -> MUST remain TYPE_2
      h.reportsRepo.findOne.mockResolvedValueOnce(draft);
      const submitted = await h.service.update(
        draft.id,
        { scOrPoNo: 'SC-1/PO-1', stageOfFailure: 'S1', defectDescription: 'D1', isDraft: false } as any,
        { id: 'op-1', role: Role.OPERATOR } as any,
      );
      expect(submitted.flowType).toBe(FlowType.TYPE_2);
      expect(submitted.status).toBe(ReportStatus.PENDING_INSPECTION);

      // Brand-new report created after switch gets TYPE_1
      const fresh = await h.service.create(
        { scOrPoNo: 'SC-2/PO-2', stageOfFailure: 'S1', defectDescription: 'D2' } as any,
        { id: 'op-1', role: Role.OPERATOR } as any,
      );
      expect(fresh.flowType).toBe(FlowType.TYPE_1);
    });

    it('blocks SM-created shortcut to GM for TYPE_2 while keeping it for TYPE_1', async () => {
      const h = buildMutationHarness(FlowType.TYPE_2);
      await expect(
        h.service.create(
          {
            scOrPoNo: 'SC-1/PO-1',
            stageOfFailure: 'S1',
            defectDescription: 'SM shortcut',
            inlineInspection: { responsibleParty: 'OPERATOR', costEstimate: 10 },
            inlineSmReview: { loopholeNote: 'L', decisionNote: 'D' },
          } as any,
          { id: 'sm-1', role: Role.SENIOR_MANAGER } as any,
        ),
      ).rejects.toThrow(ForbiddenException);

      h.state.activeFlowType = FlowType.TYPE_1;
      const type1Report = await h.service.create(
        {
          scOrPoNo: 'SC-1/PO-1',
          stageOfFailure: 'S1',
          defectDescription: 'SM shortcut',
          inlineInspection: { responsibleParty: 'OPERATOR', costEstimate: 10 },
          inlineSmReview: { loopholeNote: 'L', decisionNote: 'D' },
        } as any,
        { id: 'sm-1', role: Role.SENIOR_MANAGER } as any,
      );
      expect(type1Report.flowType).toBe(FlowType.TYPE_1);
      expect(type1Report.status).toBe(ReportStatus.PENDING_GM_APPROVAL);
    });

    it('stamps flowType server-side on RM intake', async () => {
      const seq = { id: 'AGIPL', lastValue: 0 };
      let savedReport: any = null;
      const mgr = {
        findOne: jest.fn(async (entity: any) => (entity === ReportSequence ? seq : null)),
        create: jest.fn((entity: any, data: any) => ({ ...data })),
        save: jest.fn(async (data: any) => {
          if (data.scOrPoNo) {
            savedReport = { ...data, id: 'rm-rpt-1' };
            return savedReport;
          }
          return data;
        }),
        getRepository: jest.fn((entity: any) => {
          if (entity === AppSettings) {
            return { findOne: jest.fn().mockResolvedValue({ id: 1, activeFlowType: FlowType.TYPE_2 }) };
          }
          return {
            create: jest.fn((d: any) => ({ ...d })),
            save: jest.fn(async (d: any) => d),
          };
        }),
      };
      const internalService = new InternalService(
        { manager: { transaction: jest.fn((cb: any) => cb(mgr)) } } as any,
        {} as any,
        {} as any,
      );
      await internalService.createFromRM({
        type: 'REWORK',
        scNumber: 'SC-9',
        poNumber: 'PO-9',
        component: 'Gauge',
        quantityAffected: 1,
        defectDescription: 'Scratch',
        responsibleParty: 'OPERATOR',
        raisedByName: 'RM User',
      });
      expect(savedReport.flowType).toBe(FlowType.TYPE_2);
      expect(savedReport.status).toBe(ReportStatus.PENDING_ACCOUNTS_REVIEW);
    });
  });

  describe('End-to-end transitions & cross-flow blocks', () => {
    it('runs TYPE_1 end-to-end: Accounts -> SM -> GM -> APPROVED (+ fault event)', async () => {
      const h = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_1,
        status: ReportStatus.PENDING_ACCOUNTS_REVIEW,
        raisedById: 'insp-1',
      });

      await h.service.transitionStatus(
        'rpt-1',
        ReportStatus.PENDING_SM_REVIEW,
        'verified',
        { id: 'acc-1', role: Role.ACCOUNTS } as any,
      );
      expect(h.report.status).toBe(ReportStatus.PENDING_SM_REVIEW);

      await h.service.smReview(
        'rpt-1',
        { loopholeNote: 'L', decisionNote: 'D', costEstimate: 175, forwardToGm: true },
        { id: 'sm-1', role: Role.SENIOR_MANAGER } as any,
      );
      expect(h.report.status).toBe(ReportStatus.PENDING_GM_APPROVAL);

      await h.service.gmApprove(
        'rpt-1',
        { approved: true, remarks: 'OK' },
        { id: 'gm-1', role: Role.GENERAL_MANAGER } as any,
      );
      expect(h.report.status).toBe(ReportStatus.APPROVED);
      expect(h.events.emit).toHaveBeenCalledWith('report.approved.operator_fault', expect.anything());
    });

    it('runs TYPE_2 end-to-end: Accounts -> Senior Approver (edit + approve) -> APPROVED (+ operator & vendor events)', async () => {
      const h = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_2,
        status: ReportStatus.PENDING_ACCOUNTS_REVIEW,
      });

      await h.service.transitionStatus(
        'rpt-1',
        ReportStatus.PENDING_SENIOR_APPROVAL,
        'verified',
        { id: 'acc-1', role: Role.ACCOUNTS } as any,
      );
      expect(h.report.status).toBe(ReportStatus.PENDING_SENIOR_APPROVAL);

      // Full-form edit + cost recalculation + audit log
      await h.service.editFields(
        'rpt-1',
        [
          { field: 'defectDescription', value: 'Updated defect' },
          { field: 'materialCost', value: '300' },
          { field: 'quantity', value: '4' },
        ],
        { id: 'sa-1', role: Role.SENIOR_APPROVER } as any,
      );
      expect(h.report.defectDescription).toBe('Updated defect');
      expect(h.report.quantity).toBe(4);
      expect(h.report.inspectionDetail.materialCost).toBe(300);
      expect(h.report.inspectionDetail.costEstimate).toBe(375); // 300 + 50 + 25
      expect(h.auditLogs.filter((l) => l.actionType === AuditActionType.FIELD_EDIT)).toHaveLength(3);
      expect(h.auditLogs.find((l) => l.fieldName === 'defectDescription')).toMatchObject({
        oldValue: 'Initial defect',
        newValue: 'Updated defect',
      });
      expect(h.auditLogs.find((l) => l.fieldName === 'materialCost')).toMatchObject({
        oldValue: '100',
        newValue: '300',
      });

      // Senior Approve directly to APPROVED (no GM step)
      await h.service.seniorApprove(
        'rpt-1',
        {
          approved: true,
          loopholeNote: 'Clamp worn',
          decisionNote: 'Replace & rework',
          biasedFlag: true,
          remarks: 'Direct to Stores',
        },
        { id: 'sa-1', role: Role.SENIOR_APPROVER } as any,
      );
      expect(h.report.status).toBe(ReportStatus.APPROVED);
      expect(h.savedSeniorApprovals[0]).toMatchObject({
        reportId: 'rpt-1',
        approverId: 'sa-1',
        approved: true,
        loopholeNote: 'Clamp worn',
        decisionNote: 'Replace & rework',
        biasedFlag: true,
        remarks: 'Direct to Stores',
      });
      expect(h.events.emit).toHaveBeenCalledWith(
        'report.status.changed',
        expect.objectContaining({ reportId: 'rpt-1', status: ReportStatus.APPROVED }),
      );
      expect(h.events.emit).toHaveBeenCalledWith('report.approved.operator_fault', expect.anything());
    });

    it('emits vendor_fault when Senior Approver approves a VENDOR-fault TYPE_2 report', async () => {
      const h = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_2,
        status: ReportStatus.PENDING_SENIOR_APPROVAL,
        inspectionDetail: {
          id: 'insp-1',
          responsibleParty: ResponsibleParty.VENDOR,
          responsibleId: '11111111-1111-1111-1111-111111111111',
          costEstimate: 500,
        } as any,
      });

      await h.service.seniorApprove(
        'rpt-1',
        { approved: true, loopholeNote: 'Vendor issue', decisionNote: 'Debit vendor' },
        { id: 'sa-1', role: Role.SENIOR_APPROVER } as any,
      );
      expect(h.events.emit).toHaveBeenCalledWith('report.approved.vendor_fault', expect.anything());
    });

    it('rejects every cross-flow transition and role violation', async () => {
      const t2 = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_2,
        status: ReportStatus.PENDING_ACCOUNTS_REVIEW,
      });
      await expect(
        t2.service.transitionStatus('rpt-1', ReportStatus.PENDING_SM_REVIEW, 'bad', { id: 'a1', role: Role.ACCOUNTS } as any),
      ).rejects.toThrow(BadRequestException);
      await expect(
        t2.service.smReview('rpt-1', { loopholeNote: 'L', decisionNote: 'D', costEstimate: 1, forwardToGm: true }, { id: 'sm', role: Role.SENIOR_MANAGER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t2.service.gmApprove('rpt-1', { approved: true }, { id: 'gm', role: Role.GENERAL_MANAGER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t2.service.editField('rpt-1', 'componentName', 'X', { id: 'sm', role: Role.SENIOR_MANAGER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t2.service.editField('rpt-1', 'componentName', 'X', { id: 'gm', role: Role.GENERAL_MANAGER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t2.service.transitionStatus('rpt-1', ReportStatus.PENDING_SENIOR_APPROVAL, 'x', { id: 'sm', role: Role.SENIOR_MANAGER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t2.service.transitionStatus('rpt-1', ReportStatus.PENDING_SENIOR_APPROVAL, 'x', { id: 'sa', role: Role.SENIOR_APPROVER } as any),
      ).rejects.toThrow(ForbiddenException);

      // Senior Approver cannot act on or edit TYPE_1
      const t1 = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_1,
        status: ReportStatus.PENDING_SENIOR_APPROVAL,
      });
      await expect(
        t1.service.seniorApprove('rpt-1', { approved: true, loopholeNote: 'L', decisionNote: 'D' }, { id: 'sa', role: Role.SENIOR_APPROVER } as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        t1.service.editField('rpt-1', 'componentName', 'X', { id: 'sa', role: Role.SENIOR_APPROVER } as any),
      ).rejects.toThrow(ForbiddenException);

      // Accounts cannot move TYPE_1 to PENDING_SENIOR_APPROVAL
      t1.report.status = ReportStatus.PENDING_ACCOUNTS_REVIEW;
      await expect(
        t1.service.transitionStatus('rpt-1', ReportStatus.PENDING_SENIOR_APPROVAL, 'bad', { id: 'a1', role: Role.ACCOUNTS } as any),
      ).rejects.toThrow(BadRequestException);

      // Senior Approver cannot edit protected fields or outside PENDING_SENIOR_APPROVAL
      const t2Pending = makeInMemoryWorkflowHarness({
        flowType: FlowType.TYPE_2,
        status: ReportStatus.PENDING_SENIOR_APPROVAL,
      });
      for (const forbiddenField of ['id', 'reportNumber', 'status', 'flowType']) {
        await expect(
          t2Pending.service.editField('rpt-1', forbiddenField, 'HACK', { id: 'sa', role: Role.SENIOR_APPROVER } as any),
        ).rejects.toThrow(BadRequestException);
      }
      await expect(
        t2Pending.service.editField('rpt-1', 'flowType', 'TYPE_1', { id: 'admin', role: Role.ADMIN } as any),
      ).rejects.toThrow(BadRequestException);

      t2Pending.report.status = ReportStatus.APPROVED;
      await expect(
        t2Pending.service.editField('rpt-1', 'componentName', 'Late', { id: 'sa', role: Role.SENIOR_APPROVER } as any),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('TYPE_2 notifications (no SM/GM alerts)', () => {
    const buildHandler = () => {
      const users = [
        { id: '11111111-1111-1111-1111-111111111111', email: 'insp@v.com', role: Role.INSPECTOR },
        { id: '22222222-2222-2222-2222-222222222222', email: 'acc@v.com', role: Role.ACCOUNTS },
        { id: '33333333-3333-3333-3333-333333333333', email: 'store@v.com', role: Role.STORE_MANAGER },
        { id: '44444444-4444-4444-4444-444444444444', email: 'sa@v.com', role: Role.SENIOR_APPROVER },
        { id: '55555555-5555-5555-5555-555555555555', email: 'sm@v.com', role: Role.SENIOR_MANAGER },
        { id: '66666666-6666-6666-6666-666666666666', email: 'gm@v.com', role: Role.GENERAL_MANAGER },
      ];
      const usersRepo = {
        find: jest.fn(async (q: any) => {
          if (Array.isArray(q.where)) {
            const ids = q.where.map((w: any) => w.id);
            return users.filter((u) => ids.includes(u.id));
          }
          return users.filter((u) => u.role === q.where.role);
        }),
        findOne: jest.fn(async (q: any) => users.find((u) => u.id === q.where.id) || null),
      };
      const notificationsService = { create: jest.fn().mockResolvedValue({}) };
      const handler = new StatusNotificationHandler(usersRepo as any, {} as any, notificationsService as any);
      return { handler, notificationsService };
    };

    it('sends NO notification on TYPE_2 ACCOUNTS_DRAFT', async () => {
      const { handler, notificationsService } = buildHandler();
      await handler.handleAccountsDraft(
        { id: 'r1', flowType: FlowType.TYPE_2 } as any,
        {} as any,
        'http://x',
        async () => ({}),
      );
      expect(notificationsService.create).not.toHaveBeenCalled();
    });

    it('notifies SENIOR_APPROVER when Accounts submits TYPE_2', async () => {
      const { handler, notificationsService } = buildHandler();
      await handler.handlePendingSeniorApproval(
        { id: 'r1', reportNumber: 'R1', flowType: FlowType.TYPE_2 } as any,
        {} as any,
        'http://x',
        async () => ({}),
      );
      expect(notificationsService.create).toHaveBeenCalledTimes(1);
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ userEmail: 'sa@v.com' }),
      );
    });

    it('on TYPE_2 APPROVED notifies Accounts, Stores, Admin, Inspector and skips SM/GM', async () => {
      const { handler, notificationsService } = buildHandler();
      const notifyAdmins = jest.fn();
      const sendPrivateSm = jest.fn();
      await handler.handleApproved(
        {
          id: 'r1',
          reportNumber: 'R1',
          flowType: FlowType.TYPE_2,
          inspectionDetail: { inspectorId: '11111111-1111-1111-1111-111111111111' },
        } as any,
        {} as any,
        'http://x',
        async () => ({}),
        notifyAdmins,
        sendPrivateSm,
      );
      const emails = notificationsService.create.mock.calls.map((c: any) => c[0].userEmail).sort();
      expect(emails).toEqual(['acc@v.com', 'insp@v.com', 'store@v.com']);
      expect(notifyAdmins).toHaveBeenCalled();
      expect(sendPrivateSm).not.toHaveBeenCalled();
    });

    it('on TYPE_2 REJECTED notifies Inspector, Accounts, Admin and skips SM/GM', async () => {
      const { handler, notificationsService } = buildHandler();
      const notifyAdmins = jest.fn();
      const sendPrivateSm = jest.fn();
      await handler.handleRejected(
        {
          id: 'r1',
          reportNumber: 'R1',
          flowType: FlowType.TYPE_2,
          inspectionDetail: { inspectorId: '11111111-1111-1111-1111-111111111111' },
        } as any,
        {} as any,
        'http://x',
        async () => ({}),
        notifyAdmins,
        sendPrivateSm,
      );
      const emails = notificationsService.create.mock.calls.map((c: any) => c[0].userEmail).sort();
      expect(emails).toEqual(['acc@v.com', 'insp@v.com']);
      expect(notifyAdmins).toHaveBeenCalled();
      expect(sendPrivateSm).not.toHaveBeenCalled();
    });
  });

  describe('Attachments, images, notifications access & user DTO', () => {
    it('allows Admin to validate SENIOR_APPROVER in CreateUserDto', async () => {
      const dto = Object.assign(new CreateUserDto(), {
        name: 'Senior Approver',
        email: 'sa@velan.com',
        role: Role.SENIOR_APPROVER,
        tempPassword: 'Password123',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('grants SENIOR_APPROVER notification access for reports', async () => {
      const svc = new NotificationsService(
        { findOne: jest.fn() } as any,
        { findOne: jest.fn().mockResolvedValue({ id: 'r1' }) } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      expect(await svc.canAccessReportNotifications('r1', 'sa-1', Role.SENIOR_APPROVER)).toBe(true);
    });

    it('restricts SENIOR_APPROVER attachment & image mutations to TYPE_2 + PENDING_SENIOR_APPROVAL', async () => {
      const reportRepo = {
        findOne: jest.fn().mockResolvedValue({
          id: 'r1',
          flowType: FlowType.TYPE_1,
          status: ReportStatus.PENDING_SENIOR_APPROVAL,
        }),
      };
      const attSvc = new AttachmentsService({} as any, reportRepo as any, {} as any);
      await expect(
        attSvc.uploadAttachment(
          'r1',
          { mimetype: 'image/png', size: 100, originalname: 'a.png', buffer: Buffer.from('x') } as any,
          'sa-1',
          Role.SENIOR_APPROVER,
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(attSvc.deleteAttachment('r1', 'att-1', Role.SENIOR_APPROVER)).rejects.toThrow(
        ForbiddenException,
      );

      const mgrRepo = { findOne: reportRepo.findOne };
      const imgSvc = new DefectReportsImageService(
        { manager: { transaction: (cb: any) => cb({ getRepository: () => mgrRepo }) } } as any,
        {} as any,
      );
      await expect(
        imgSvc.uploadImages('r1', [], { id: 'sa-1', role: Role.SENIOR_APPROVER } as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('excludes SENIOR_APPROVER from report creation, draft update, and generic status transition', () => {
      const createRoles = Reflect.getMetadata(ROLES_KEY, DefectReportsController.prototype.create);
      const updateRoles = Reflect.getMetadata(ROLES_KEY, DefectReportsController.prototype.update);
      const statusRoles = Reflect.getMetadata(ROLES_KEY, DefectReportsController.prototype.transitionStatus);
      const seniorApproveRoles = Reflect.getMetadata(ROLES_KEY, DefectReportsController.prototype.seniorApprove);

      expect(createRoles).not.toContain(Role.SENIOR_APPROVER);
      expect(updateRoles).not.toContain(Role.SENIOR_APPROVER);
      expect(statusRoles).not.toContain(Role.SENIOR_APPROVER);
      expect(seniorApproveRoles).toEqual([Role.SENIOR_APPROVER]);
    });
  });

  describe('Option A single-transaction issue-components & RM handleMaterialIssued', () => {
    it.each([FlowType.TYPE_1, FlowType.TYPE_2])(
      'issues components once in a single txn without calling componentIssueService for %s',
      async (flowType) => {
        const storeId = '33333333-3333-3333-3333-333333333333';
        const raiserId = '11111111-1111-1111-1111-111111111111';
        const h = makeInMemoryWorkflowHarness({
          flowType,
          status: ReportStatus.APPROVED,
          raisedById: raiserId,
          componentsIssued: false,
        });

        await h.service.issueComponents(
          'rpt-1',
          { remarks: 'Received by stores' },
          { id: storeId, role: Role.STORE_MANAGER } as any,
        );

        expect(h.componentIssueService.issueComponents).not.toHaveBeenCalled();
        expect(h.savedIssues).toHaveLength(1);
        expect(h.savedIssues[0]).toMatchObject({
          reportId: 'rpt-1',
          storeManagerId: storeId,
          issuedToId: raiserId,
          remarks: 'Received by stores',
        });
        expect(h.report.componentsIssued).toBe(true);
        expect(h.report.status).toBe(ReportStatus.COMPONENTS_ISSUED);
        expect(h.auditLogs.filter((l) => l.actionType === AuditActionType.COMPONENT_ISSUED)).toHaveLength(1);
        expect(h.events.emit).toHaveBeenCalledTimes(2);
        expect(h.events.emit).toHaveBeenCalledWith(
          'report.status.changed',
          expect.objectContaining({ fromStatus: ReportStatus.APPROVED, status: ReportStatus.COMPONENTS_ISSUED }),
        );
        expect(h.events.emit).toHaveBeenCalledWith(
          'component.issued',
          expect.objectContaining({ issueId: 'issue-1', reportId: 'rpt-1', issuedToId: raiserId }),
        );
      },
    );

    it('wraps RM handleMaterialIssued in a locked txn, writes AuditLog, fixes fromStatus to APPROVED, and is idempotent', async () => {
      const report: any = {
        id: 'rm-rpt-1',
        reportNumber: 'AGIPL-2026-ERR-00099',
        componentName: 'Dial Indicator',
        status: ReportStatus.APPROVED,
        componentsIssued: false,
      };
      const savedIssues: any[] = [];
      const savedAudits: any[] = [];

      const reportsMgrRepo = {
        findOne: jest.fn(async () => report),
        save: jest.fn(async (val: any) => Object.assign(report, val)),
      };
      const issueMgrRepo = {
        create: jest.fn((val: any) => ({ ...val })),
        save: jest.fn(async (val: any) => {
          savedIssues.push(val);
          return val;
        }),
      };
      const auditMgrRepo = {
        create: jest.fn((val: any) => ({ ...val })),
        save: jest.fn(async (val: any) => {
          savedAudits.push(val);
          return val;
        }),
      };
      const transaction = jest.fn(async (cb: any) =>
        cb({
          getRepository: (entity: any) => {
            if (entity === DefectReport) return reportsMgrRepo;
            if (entity === ComponentIssue) return issueMgrRepo;
            if (entity === AuditLog) return auditMgrRepo;
            return reportsMgrRepo;
          },
        }),
      );
      const workflowService = { emitStatusChange: jest.fn() };
      const internalService = new InternalService(
        { manager: { transaction } } as any,
        {} as any,
        workflowService as any,
      );

      const dto = {
        ecrId: 'rm-rpt-1',
        reportNumber: 'AGIPL-2026-ERR-00099',
        issuedQty: 3,
        issuedByName: 'RM Clerk',
        issuedAt: '2026-12-26T06:00:00.000Z',
        stockTransactionId: 'TX-42',
      };

      const res1 = await internalService.handleMaterialIssued(dto);
      expect(res1).toEqual({
        success: true,
        reportNumber: 'AGIPL-2026-ERR-00099',
        newStatus: 'COMPONENTS_ISSUED',
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(reportsMgrRepo.findOne).toHaveBeenCalledWith({
        where: { reportNumber: 'AGIPL-2026-ERR-00099' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(savedIssues).toHaveLength(1);
      expect(savedIssues[0]).toMatchObject({
        reportId: 'rm-rpt-1',
        storeManagerId: null,
        issuedToId: null,
      });
      expect(savedAudits).toHaveLength(1);
      expect(savedAudits[0]).toMatchObject({
        reportId: 'rm-rpt-1',
        actorId: null,
        actorRole: Role.STORE_MANAGER,
        actionType: AuditActionType.COMPONENT_ISSUED,
        fromStatus: ReportStatus.APPROVED,
        toStatus: ReportStatus.COMPONENTS_ISSUED,
      });
      expect(workflowService.emitStatusChange).toHaveBeenCalledTimes(1);
      expect(workflowService.emitStatusChange).toHaveBeenCalledWith(
        report,
        ReportStatus.APPROVED,
        expect.objectContaining({ id: 'RM_SYSTEM', name: 'RM Clerk', role: Role.STORE_MANAGER }),
        'Components Issued',
        expect.stringContaining('TX-42'),
      );

      // Idempotent retry
      const res2 = await internalService.handleMaterialIssued(dto);
      expect(res2).toEqual({ success: true, message: 'Already processed' });
      expect(savedIssues).toHaveLength(1);
      expect(savedAudits).toHaveLength(1);
      expect(workflowService.emitStatusChange).toHaveBeenCalledTimes(1);
    });
  });
});
