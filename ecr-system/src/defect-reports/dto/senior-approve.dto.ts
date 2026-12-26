import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class SeniorApproveDto {
  @IsBoolean()
  approved: boolean;

  @IsNotEmpty()
  @IsString()
  loopholeNote: string;

  @IsNotEmpty()
  @IsString()
  decisionNote: string;

  @IsOptional()
  @IsBoolean()
  biasedFlag?: boolean;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costEstimate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  timeEstimateHours?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  lossAmount?: number;

  @IsOptional()
  @IsObject()
  rejectionStageCosts?: Record<string, any>;
}
