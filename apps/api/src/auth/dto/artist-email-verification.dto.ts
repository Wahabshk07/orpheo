import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class ArtistEmailVerificationDto {
  @IsString() @MinLength(20) @MaxLength(128)
  token!: string;
}

export class ResendArtistEmailVerificationDto {
  @IsEmail() @MaxLength(254)
  email!: string;
}
