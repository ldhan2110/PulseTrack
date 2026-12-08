import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class LabelItemDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  name: string;

  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, {
    message: 'color must be a hex color like #3b82f6',
  })
  color: string;

  @IsBoolean()
  isActive: boolean;
}

export class SetLabelsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LabelItemDto)
  labels: LabelItemDto[];
}
