import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'alice@nexora.dev' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: 'StrongPass123!', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiProperty({ example: 'Alice Rivera' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Acme Engineering' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  tenantName?: string;

  @ApiPropertyOptional({ example: 'acme-eng' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'tenantSlug must be lowercase alphanumeric with hyphens',
  })
  @MaxLength(80)
  tenantSlug?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'alice@nexora.dev' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: 'StrongPass123!' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ description: 'Optional tenant ID to bind to the issued access token' })
  @IsOptional()
  @IsUUID()
  tenantId?: string;
}

export class SwitchTenantDto {
  @ApiProperty({ description: 'Target tenant UUID where the user holds an active membership' })
  @IsUUID()
  tenantId!: string;
}
