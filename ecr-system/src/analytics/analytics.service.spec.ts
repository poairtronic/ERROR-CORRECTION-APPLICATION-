import { Test, TestingModule } from '@nestjs/testing';
import { AnalyticsService } from './analytics.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DefectReport } from '../defect-reports/defect-report.entity';
import { InspectionDetail } from '../inspection/inspection-detail.entity';
import { SmReview } from '../sm-review/sm-review.entity';
import { GmApproval } from '../gm-approval/gm-approval.entity';
import { ComponentIssue } from '../component-issue/component-issue.entity';
import { AuditLog } from '../audit-log/audit-log.entity';

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let mockReportsRepo: any;
  let mockInspectRepo: any;

  beforeEach(async () => {
    mockReportsRepo = {
      count: jest.fn().mockResolvedValue(10),
      sum: jest.fn().mockResolvedValue(5000),
      createQueryBuilder: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        { status: 'PENDING_INSPECTION', count: '10', componentsIssued: 'false' }
      ]),
      getRawOne: jest.fn().mockResolvedValue({ totalCost: 5000, totalLoss: 1000 }),
    };

    mockInspectRepo = {
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
      getRawOne: jest.fn().mockResolvedValue({ totalCost: 5000, totalLoss: 1000 }),
    };

    const mockSmRepo = {
      createQueryBuilder: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ totalCost: 5000, totalLoss: 1000 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: getRepositoryToken(DefectReport), useValue: mockReportsRepo },
        { provide: getRepositoryToken(InspectionDetail), useValue: mockInspectRepo },
        { provide: getRepositoryToken(SmReview), useValue: mockSmRepo },
        { provide: getRepositoryToken(GmApproval), useValue: {} },
        { provide: getRepositoryToken(ComponentIssue), useValue: {} },
        { provide: getRepositoryToken(AuditLog), useValue: {} },
      ],
    }).compile();

    service = module.get<AnalyticsService>(AnalyticsService);
  });

  it('should generate accurate Executive KPIs', async () => {
    const kpis = await service.getExecutiveKpis();
    expect(kpis.totalReports).toBe(10);
    expect(kpis.totalCost).toBe(5000);
    expect(kpis.openReports).toBe(10);
  });

  it('should flag inspection bottlenecks in rule-based insights', async () => {
    mockReportsRepo.count.mockResolvedValue(6); // Trigger bottleneck rule > 5
    const insights = await service.getRuleBasedInsights();
    expect(insights).toContain('Inspection bottleneck detected: 6 reports awaiting inspection.');
  });

  it('should get material intelligence', async () => {
    mockInspectRepo.getRawMany.mockResolvedValueOnce([{ material: 'OHNS', defects: '8', cost: '6126' }]);
    const result = await service.getMaterialIntelligence();
    expect(result).toEqual([{ material: 'OHNS', defects: '8', cost: '6126' }]);
  });

  it('should return detailed monthly and responsibility breakdown', async () => {
    mockReportsRepo.getRawMany
      .mockResolvedValueOnce([
        { month: '2026-12', party: 'VENDOR', count: '3', closed: '1', rejected: '0', totalCost: '1500', totalLoss: '200' },
        { month: '2026-12', party: 'OPERATOR', count: '1', closed: '0', rejected: '0', totalCost: '500', totalLoss: '0' },
      ])
      .mockResolvedValueOnce([
        { party: 'VENDOR', count: '3', closed: '1', rejected: '0', totalCost: '1500', totalLoss: '200' },
        { party: 'OPERATOR', count: '1', closed: '0', rejected: '0', totalCost: '500', totalLoss: '0' },
      ])
      .mockResolvedValueOnce([{ component: 'AIR RING GAUGE', defects: '4', totalCost: '2000' }])
      .mockResolvedValueOnce([{ errorType: 'Crack', defects: '2', totalCost: '1200' }])
      .mockResolvedValueOnce([{ stage: 'OP10_TURNING', defects: '3', totalCost: '1500' }]);
    mockInspectRepo.getRawMany.mockResolvedValueOnce([
      { party: 'VENDOR', name: 'SMK', defects: '3', closed: '1', totalCost: '1500', totalLoss: '200' },
    ]);

    const result = await service.getDetailedBreakdown();
    expect(result.monthlyBreakdown).toHaveLength(1);
    expect(result.monthlyBreakdown[0].total).toBe(4);
    expect(result.monthlyBreakdown[0].VENDOR).toBe(3);
    expect(result.monthlyBreakdown[0].OPERATOR).toBe(1);
    expect(result.responsibilityBreakdown[0].percentage).toBe(75);
    expect(result.entityBreakdown[0].name).toBe('SMK');
    expect(result.componentBreakdown[0].name).toBe('AIR RING GAUGE');
  });
});
