import { Transform } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsNotEmpty, IsOptional, IsString, IsUrl,
  MaxLength, MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimOptional = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class RegisterArtistDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @MinLength(10) @MaxLength(128)
  password!: string;

  @Transform(trimString)
  @IsString() @MinLength(2) @MaxLength(60)
  displayName!: string;

  @Transform(trimString)
  @IsString() @MinLength(2) @MaxLength(80)
  stageName!: string;

  @Transform(trimString)
  @IsString() @MinLength(2) @MaxLength(80)
  city!: string;

  @Transform(({ value }) => Array.isArray(value) ? value.map((item) => typeof item === 'string' ? item.trim() : item) : value)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12)
  @IsString({ each: true }) @IsNotEmpty({ each: true }) @MaxLength(40, { each: true })
  genres!: string[];

  @Transform(trimOptional)
  @IsOptional() @IsString() @MaxLength(500)
  bio?: string;

  @Transform(trimOptional)
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048)
  instagramUrl?: string;

  @Transform(trimOptional)
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048)
  spotifyUrl?: string;

  @Transform(trimOptional)
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048)
  youtubeUrl?: string;
}
