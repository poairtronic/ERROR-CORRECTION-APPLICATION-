import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { User } from '../users/user.entity';

@Entity('app_settings_audit_log')
export class AppSettingsAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'setting_key', type: 'varchar', length: 64 })
  settingKey: string;

  @Column({ name: 'old_value', type: 'varchar', length: 64, nullable: true })
  oldValue: string | null;

  @Column({ name: 'new_value', type: 'varchar', length: 64 })
  newValue: string;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'changed_by_id' })
  changedBy: User | null;

  @Column({ name: 'changed_by_id', type: 'uuid', nullable: true })
  changedById: string | null;

  @Column({ name: 'changed_by_role', type: 'varchar', length: 50 })
  changedByRole: string;

  @Index('IDX_app_settings_audit_log_changed_at')
  @CreateDateColumn({ name: 'changed_at' })
  changedAt: Date;
}
