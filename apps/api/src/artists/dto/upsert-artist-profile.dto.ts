import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';

export class UpsertArtistProfileDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(2) @MaxLength(80)
  stageName!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(2) @MaxLength(80)
  city!: string;

  @Transform(({ value }) => Array.isArray(value) ? value.map((genre) => typeof genre === 'string' ? genre.trim() : genre) : value)
  @IsArray() @ArrayMaxSize(12)
  @IsString({ each: true }) @IsNotEmpty({ each: true }) @MaxLength(40, { each: true })
  genres!: string[];

  @Transform(({ value }) => typeof value === 'string' ? value.trim() || undefined : value)
  @IsOptional() @IsString() @MaxLength(500)
  bio?: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() || undefined : value)
  @IsOptional() @IsUrl() @MaxLength(2048)
  instagramUrl?: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() || undefined : value)
  @IsOptional() @IsUrl() @MaxLength(2048)
  spotifyUrl?: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() || undefined : value)
  @IsOptional() @IsUrl() @MaxLength(2048)
  youtubeUrl?: string;
}
