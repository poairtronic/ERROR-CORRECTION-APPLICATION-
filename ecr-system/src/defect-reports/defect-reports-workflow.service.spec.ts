import { DefectReportsWorkflowService } from './defect-reports-workflow.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DefectReport } from './defect-report.entity';
import { ComponentIssue } from '../component-issue/component-issue.entity';
import { AuditLog, AuditActionType } from '../audit-log/audit-log.entity';

describe('DefectReportsWorkflowService', () => {
  let service: DefectReportsWorkflowService;
  let reportsRepo: any;
  let inspectionRepo: any;
  let smReviewRepo: any;
  let gmApprovalRepo: any;
  let auditRepo: any;
  let events: any;
  let componentIssueService: any;

  const mockReport = {
    id: 'rpt-1',
    reportNumber: 'AGIPL-2026-ERR-00001',
    status: 'NEW_PRODUCTION',
    raisedById: 'user-1',
    raisedBy: { id: 'user-1', name: 'Operator1' },
    inspectionDetail: null,
    smReview: null,
    gmApproval: null,
  };

  beforeEach(() => {
    const createMockRepo = () => ({
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn().mockImplementation((entity: any) => Promise.resolve(entity)),
      create: jest.fn().mockImplementation((data: any) => data),
      manager: {
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn(),
          find: jest.fn(),
          save: jest.fn().mockImplementation((entity: any) => Promise.resolve(entity)),
          create: jest.fn().mockImplementation((data: any) => data),
        }),
        transaction: jest.fn((fn: any) => fn({
          getRepository: jest.fn().mockReturnValue({
            findOne: jest.fn().mockResolvedValue(mockReport),
            save: jest.fn().mockImplementation((entity: any) => Promise.resolve(entity)),
            create: jest.fn().mockImplementation((data: any) => data),
          }),
        })),
      },
    });

    reportsRepo = createMockRepo();
    inspectionRepo = createMockRepo();
    smReviewRepo = createMockRepo();
    gmApprovalRepo = createMockRepo();
    auditRepo = createMockRepo();
    events = { emit: jest.fn() };
    componentIssueService = {
      issueComponents: jest.fn().mockResolvedValue({ id: 'issue-1' }),
    };

    service = new DefectReportsWorkflowService(
      reportsRepo,
      inspectionRepo,
      smReviewRepo,
      gmApprovalRepo,
      auditRepo,
      events,
      componentIssueService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('logStatusChange', () => {
    it('should create an audit log entry', async () => {
      const actor = { id: 'user-1', role: 'INSPECTOR' } as any;
      await service.logStatusChange('rpt-1', actor, 'NEW_PRODUCTION' as any, 'PENDING_INSPECTION' as any, 'Submitted');
      expect(auditRepo.save).toHaveBeenCalled();
      expect(auditRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reportId: 'rpt-1',
          actorId: 'user-1',
          actorRole: 'INSPECTOR',
        }),
      );
    });

    it('should use provided manager repository if given', async () => {
      const mockManager = {
        getRepository: jest.fn().mockReturnValue({
          save: jest.fn().mockResolvedValue({}),
          create: jest.fn().mockImplementation((data: any) => data),
        }),
      } as any;
      const actor = { id: 'user-1', role: 'INSPECTOR' } as any;
      await service.logStatusChange('rpt-1', actor, 'NEW_PRODUCTION' as any, 'PENDING_INSPECTION' as any, 'test', mockManager);
      expect(mockManager.getRepository).toHaveBeenCalled();
    });
  });

  describe('emitStatusChange', () => {
    it('should emit report.status.changed event', () => {
      const report = { ...mockReport, status: 'PENDING_INSPECTION' } as any;
      const actor = { id: 'user-1', role: 'INSPECTOR' } as any;
      service.emitStatusChange(report, 'NEW_PRODUCTION' as any, actor, 'Submitted', 'Initial submission');
      expect(events.emit).toHaveBeenCalledWith(
        'report.status.changed',
        expect.objectContaining({
          reportId: 'rpt-1',
          status: 'PENDING_INSPECTION',
          fromStatus: 'NEW_PRODUCTION',
        }),
      );
    });

    it('should not throw if event emission fails', () => {
      events.emit.mockImplementation(() => { throw new Error('Event error'); });
      const report = { ...mockReport } as any;
      // Should swallow the error
      expect(() => service.emitStatusChange(report, 'DRAFT' as any)).not.toThrow();
    });
  });

  describe('issueComponents', () => {
    const validUserId = '11111111-1111-1111-1111-111111111111';
    const validStoreId = '22222222-2222-2222-2222-222222222222';

    it('should save ComponentIssue, report, and AuditLog in a single transaction without calling componentIssueService', async () => {
      const approvedReport = {
        id: 'rpt-1',
        reportNumber: 'AGIPL-2026-ERR-00001',
        status: 'APPROVED',
        raisedById: validUserId,
        componentName: 'comp-1',
        quantity: 2,
        componentsIssued: false,
      };

      const savedIssues: any[] = [];
      const savedAudits: any[] = [];
      const savedReports: any[] = [];

      const reportMgrRepo = {
        findOne: jest.fn().mockResolvedValue(approvedReport),
        save: jest.fn().mockImplementation((entity: any) => {
          savedReports.push(entity);
          return Promise.resolve(entity);
        }),
        create: jest.fn().mockImplementation((data: any) => data),
      };
      const issueMgrRepo = {
        save: jest.fn().mockImplementation((entity: any) => {
          const saved = { ...entity, id: 'issue-txn-1' };
          savedIssues.push(saved);
          return Promise.resolve(saved);
        }),
        create: jest.fn().mockImplementation((data: any) => data),
      };
      const auditMgrRepo = {
        save: jest.fn().mockImplementation((entity: any) => {
          savedAudits.push(entity);
          return Promise.resolve(entity);
        }),
        create: jest.fn().mockImplementation((data: any) => data),
      };

      reportsRepo.manager.transaction = jest.fn((fn: any) => fn({
        getRepository: jest.fn((entity: any) => {
          if (entity === DefectReport) return reportMgrRepo;
          if (entity === ComponentIssue) return issueMgrRepo;
          if (entity === AuditLog) return auditMgrRepo;
          return reportMgrRepo;
        }),
      }));

      const actor = { id: validStoreId, role: 'STORE_MANAGER' } as any;
      const result = await service.issueComponents('rpt-1', { remarks: 'Parts issued' }, actor);

      expect(componentIssueService.issueComponents).not.toHaveBeenCalled();
      expect(reportMgrRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({
        lock: { mode: 'pessimistic_write' },
        relationLoadStrategy: 'query',
      }));
      expect(savedIssues).toHaveLength(1);
      expect(savedIssues[0]).toMatchObject({
        reportId: 'rpt-1',
        storeManagerId: validStoreId,
        issuedToId: validUserId,
        components: [{
          componentId: 'comp-1',
          componentName: 'comp-1',
          qty: 2,
          source: 'ECR_STORE',
        }],
        remarks: 'Parts issued',
      });
      expect(savedReports).toHaveLength(1);
      expect(savedAudits).toHaveLength(1);
      expect(savedAudits[0]).toMatchObject({
        reportId: 'rpt-1',
        actorId: validStoreId,
        actorRole: 'STORE_MANAGER',
        actionType: AuditActionType.COMPONENT_ISSUED,
        fromStatus: 'APPROVED',
        toStatus: 'COMPONENTS_ISSUED',
      });
      expect(result.componentsIssued).toBe(true);
      expect(result.status).toBe('COMPONENTS_ISSUED');
      expect(events.emit).toHaveBeenCalledTimes(2);
      expect(events.emit).toHaveBeenCalledWith('report.status.changed', expect.objectContaining({
        reportId: 'rpt-1',
        fromStatus: 'APPROVED',
        status: 'COMPONENTS_ISSUED',
      }));
      expect(events.emit).toHaveBeenCalledWith('component.issued', expect.objectContaining({
        issueId: 'issue-txn-1',
        reportId: 'rpt-1',
        issuedToId: validUserId,
      }));
    });

    it('should omit component.issued event for RM intake reports with null raisedById', async () => {
      const rmReport = {
        id: 'rpt-rm-1',
        reportNumber: 'AGIPL-2026-ERR-00002',
        status: 'APPROVED',
        raisedById: null,
        componentName: 'Gauge',
        quantity: 1,
        componentsIssued: false,
      };
      const savedIssues: any[] = [];
      const mockRepo = {
        findOne: jest.fn().mockResolvedValue(rmReport),
        save: jest.fn().mockImplementation((e: any) => Promise.resolve(e)),
        create: jest.fn().mockImplementation((d: any) => d),
      };
      const issueRepo = {
        save: jest.fn().mockImplementation((e: any) => {
          savedIssues.push(e);
          return Promise.resolve({ ...e, id: 'issue-rm-1' });
        }),
        create: jest.fn().mockImplementation((d: any) => d),
      };
      reportsRepo.manager.transaction = jest.fn((fn: any) => fn({
        getRepository: jest.fn((entity: any) => (entity === ComponentIssue ? issueRepo : mockRepo)),
      }));

      await service.issueComponents('rpt-rm-1', { remarks: 'Issued' }, { id: validStoreId, role: 'STORE_MANAGER' } as any);

      expect(savedIssues[0].issuedToId).toBeNull();
      expect(events.emit).toHaveBeenCalledTimes(1);
      expect(events.emit).toHaveBeenCalledWith('report.status.changed', expect.anything());
      expect(events.emit).not.toHaveBeenCalledWith('component.issued', expect.anything());
    });

    it('should throw BadRequestException if components were already issued', async () => {
      const alreadyIssuedReport = {
        id: 'rpt-1',
        status: 'APPROVED',
        componentsIssued: true,
      };
      const mockMgrRepo = {
        findOne: jest.fn().mockResolvedValue(alreadyIssuedReport),
        save: jest.fn(),
        create: jest.fn(),
      };
      reportsRepo.manager.transaction = jest.fn((fn: any) => fn({
        getRepository: jest.fn().mockReturnValue(mockMgrRepo),
      }));

      const actor = { id: validStoreId, role: 'STORE_MANAGER' } as any;
      await expect(service.issueComponents('rpt-1', { remarks: 'again' }, actor))
        .rejects
        .toThrow(BadRequestException);
    });

    it('should throw BadRequestException if report is not in APPROVED status', async () => {
      const draftReport = {
        id: 'rpt-1',
        status: 'DRAFT',
      };
      const mockMgrRepo = {
        findOne: jest.fn().mockResolvedValue(draftReport),
        save: jest.fn(),
        create: jest.fn(),
      };
      reportsRepo.manager.transaction = jest.fn((fn: any) => fn({
        getRepository: jest.fn().mockReturnValue(mockMgrRepo),
      }));

      const actor = { id: 'sm-1', role: 'STORE_MANAGER' } as any;
      await expect(service.issueComponents('rpt-1', { remarks: 'test' }, actor))
        .rejects
        .toThrow(BadRequestException);
    });
  });
});
