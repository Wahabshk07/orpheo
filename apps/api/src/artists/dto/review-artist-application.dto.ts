import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class ReviewArtistApplicationDto {
  @IsIn(['APPROVE', 'REJECT', 'REQUEST_INFORMATION', 'SUSPEND', 'RESTORE'])
  action!: 'APPROVE' | 'REJECT' | 'REQUEST_INFORMATION' | 'SUSPEND' | 'RESTORE';

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @ValidateIf((dto: ReviewArtistApplicationDto) => dto.action === 'REQUEST_INFORMATION' || dto.note !== undefined)
  @IsString() @MinLength(3) @MaxLength(2000)
  note?: string;
}
