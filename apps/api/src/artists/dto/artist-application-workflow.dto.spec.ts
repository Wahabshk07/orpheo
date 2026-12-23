import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ReviewArtistApplicationDto } from './review-artist-application.dto';
import { RespondArtistInformationDto } from './respond-artist-information.dto';
import { ListArtistApplicationsDto } from './list-artist-applications.dto';

describe('Artist application workflow DTOs', () => {
  it('requires a useful operator note when requesting information', async () => {
    const missing = plainToInstance(ReviewArtistApplicationDto, { action: 'REQUEST_INFORMATION' });
    expect(await validate(missing)).not.toHaveLength(0);

    const valid = plainToInstance(ReviewArtistApplicationDto, {
      action: 'REQUEST_INFORMATION',
      note: '  Please share proof that you own the recording.  ',
    });
    expect(await validate(valid)).toHaveLength(0);
    expect(valid.note).toBe('Please share proof that you own the recording.');
  });

  it('allows actions that do not require an operator note', async () => {
    const dto = plainToInstance(ReviewArtistApplicationDto, { action: 'APPROVE' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('validates and trims applicant responses', async () => {
    const dto = plainToInstance(RespondArtistInformationDto, { message: '  Here are the requested details.  ' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.message).toBe('Here are the requested details.');
  });

  it('validates operator status filters and bounded pagination', async () => {
    const dto = plainToInstance(ListArtistApplicationsDto, {
      status: 'INFORMATION_REQUESTED', search: '  Lahore  ', page: '2', pageSize: '50',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto).toMatchObject({ search: 'Lahore', page: 2, pageSize: 50 });

    const invalid = plainToInstance(ListArtistApplicationsDto, { status: 'INVALID', page: '0', pageSize: '101' });
    expect(await validate(invalid)).not.toHaveLength(0);
  });
});
