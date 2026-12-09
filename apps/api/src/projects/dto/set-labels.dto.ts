import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LABEL_NAME_MAX } from '../../labels/label-assign.util';

export class LabelItemDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MaxLength(LABEL_NAME_MAX + 10) // loose pre-trim bound; the service enforces the trimmed limit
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
