import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
  UpdateDateColumn,
  Check,
} from 'typeorm';
import { User } from '../users/user.entity';
import { FlowType } from '../common/enums/report-status.enum';

@Entity('app_settings')
@Check('CHK_app_settings_single_row', '"id" = 1')
@Check('CHK_app_settings_active_flow_type', `"active_flow_type" IN ('TYPE_1', 'TYPE_2')`)
export class AppSettings {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  @Column({ name: 'active_flow_type', type: 'varchar', length: 20, default: FlowType.TYPE_1 })
  activeFlowType: FlowType;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by_id' })
  updatedBy: User | null;

  @Column({ name: 'updated_by_id', type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
