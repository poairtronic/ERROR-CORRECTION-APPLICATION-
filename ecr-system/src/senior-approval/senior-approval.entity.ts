import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { DefectReport } from '../defect-reports/defect-report.entity';
import { User } from '../users/user.entity';

@Entity('senior_approval')
export class SeniorApproval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => DefectReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report: DefectReport;

  @Column({ name: 'report_id', type: 'uuid', unique: true })
  reportId: string;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approver_id' })
  approver: User | null;

  @Index('IDX_senior_approval_approver_id')
  @Column({ name: 'approver_id', type: 'uuid', nullable: true })
  approverId: string | null;

  @Column({ type: 'boolean' })
  approved: boolean;

  @Column({ name: 'loophole_note', type: 'text', nullable: true })
  loopholeNote: string | null;

  @Column({ name: 'decision_note', type: 'text', nullable: true })
  decisionNote: string | null;

  @Column({ name: 'biased_flag', type: 'boolean', default: false })
  biasedFlag: boolean;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @CreateDateColumn({ name: 'approved_at' })
  approvedAt: Date;
}
