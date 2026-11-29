import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  IntegrationDto,
  IntegrationProviderType,
  IntegrationStatusType,
} from '@nexora/contracts';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, IsUrl } from 'class-validator';

export class AuthorizeQueryDto {
  @ApiPropertyOptional({ description: 'Optional custom OAuth redirect URI' })
  @IsOptional()
  @IsUrl({ require_tld: false })
  redirectUri?: string;
}

export class OAuthCallbackBodyDto {
  @ApiProperty({ description: 'OAuth authorization code issued by provider' })
  @IsNotEmpty()
  @IsString()
  code!: string;

  @ApiProperty({ description: 'Cryptographically signed OAuth state parameter' })
  @IsNotEmpty()
  @IsString()
  state!: string;

  @ApiPropertyOptional({ description: 'Redirect URI used during authorization initiation' })
  @IsOptional()
  @IsUrl({ require_tld: false })
  redirectUri?: string;
}

export class SyncIntegrationBodyDto {
  @ApiPropertyOptional({
    description: 'Force full resynchronization ignoring existing sync cursor',
  })
  @IsOptional()
  @IsBoolean()
  fullResync?: boolean;
}

export class IntegrationResponseDto implements IntegrationDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty({ enum: ['GITHUB', 'GOOGLE_CALENDAR'] })
  @IsEnum(['GITHUB', 'GOOGLE_CALENDAR'])
  provider!: IntegrationProviderType;

  @ApiProperty({ enum: ['CONNECTED', 'DISCONNECTED', 'ERROR', 'SYNCING'] })
  @IsEnum(['CONNECTED', 'DISCONNECTED', 'ERROR', 'SYNCING'])
  status!: IntegrationStatusType;

  @ApiPropertyOptional({ nullable: true })
  externalAccountId?: string | null;

  @ApiProperty()
  metadata!: Record<string, unknown>;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}
