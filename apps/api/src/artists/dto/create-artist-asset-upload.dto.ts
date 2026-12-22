import { IsIn, IsInt, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';

/** Matches the formats detectAudio can verify from file contents. */
export const ARTIST_AUDIO_MIME_TYPES = ['audio/mpeg', 'audio/wav', 'audio/flac', 'audio/mp4'] as const;

export class CreateArtistAssetUploadDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName!: string;

  @IsIn(ARTIST_AUDIO_MIME_TYPES)
  mimeType!: string;

  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @Matches(/^[A-Za-z0-9+/]{43}=$/, { message: 'checksumSha256 must be a base64-encoded SHA-256 digest' })
  checksumSha256!: string;
}
