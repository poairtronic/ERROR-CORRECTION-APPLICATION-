import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppSettings } from './app-settings.entity';
import { AppSettingsAuditLog } from './app-settings-audit-log.entity';
import { AppSettingsService } from './app-settings.service';
import { AppSettingsController } from './app-settings.controller';

@Module({
  imports: [TypeOrmModule.forFeature([AppSettings, AppSettingsAuditLog])],
  controllers: [AppSettingsController],
  providers: [AppSettingsService],
  exports: [TypeOrmModule, AppSettingsService],
})
export class AppSettingsModule {}
