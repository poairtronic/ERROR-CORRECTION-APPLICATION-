import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppSettings } from './app-settings.entity';
import { AppSettingsAuditLog } from './app-settings-audit-log.entity';
import { FlowType } from '../common/enums/report-status.enum';
import { UpdateAppSettingsDto } from './dto/update-app-settings.dto';

@Injectable()
export class AppSettingsService {
  constructor(
    @InjectRepository(AppSettings)
    private readonly settingsRepo: Repository<AppSettings>,
    @InjectRepository(AppSettingsAuditLog)
    private readonly auditRepo: Repository<AppSettingsAuditLog>,
  ) {}

  async getSettings(): Promise<AppSettings> {
    const existing = await this.settingsRepo.findOne({ where: { id: 1 } });
    if (existing) {
      return existing;
    }
    return this.settingsRepo.create({
      id: 1,
      activeFlowType: FlowType.TYPE_1,
      updatedById: null,
    });
  }

  async getActiveFlowType(): Promise<FlowType> {
    const settings = await this.getSettings();
    return settings.activeFlowType || FlowType.TYPE_1;
  }

  async updateActiveFlowType(
    dto: UpdateAppSettingsDto,
    actor: { id: string; role: string },
  ): Promise<AppSettings> {
    return this.settingsRepo.manager.transaction(async (manager) => {
      const settingsRepo = manager.getRepository(AppSettings);
      const auditRepo = manager.getRepository(AppSettingsAuditLog);

      let settings = await settingsRepo.findOne({
        where: { id: 1 },
        lock: { mode: 'pessimistic_write' },
      });

      const oldValue = settings?.activeFlowType ?? null;

      if (!settings) {
        settings = settingsRepo.create({
          id: 1,
          activeFlowType: dto.activeFlowType,
          updatedById: actor.id,
        });
      } else {
        settings.activeFlowType = dto.activeFlowType;
        settings.updatedById = actor.id;
      }

      const saved = await settingsRepo.save(settings);

      await auditRepo.save(
        auditRepo.create({
          settingKey: 'activeFlowType',
          oldValue,
          newValue: dto.activeFlowType,
          changedById: actor.id,
          changedByRole: actor.role,
        }),
      );

      return saved;
    });
  }

  async getAuditLogs(limit = 50): Promise<AppSettingsAuditLog[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return this.auditRepo.find({
      relations: ['changedBy'],
      order: { changedAt: 'DESC' },
      take: safeLimit,
    });
  }
}
