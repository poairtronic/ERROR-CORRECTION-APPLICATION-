import { IsEnum } from 'class-validator';
import { FlowType } from '../../common/enums/report-status.enum';

export class UpdateAppSettingsDto {
  @IsEnum(FlowType)
  activeFlowType: FlowType;
}
