import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SeniorApproval } from './senior-approval.entity';

@Module({
  imports: [TypeOrmModule.forFeature([SeniorApproval])],
  exports: [TypeOrmModule],
})
export class SeniorApprovalModule {}
