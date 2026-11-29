import { ApiProperty } from '@nestjs/swagger';
import { ROLE_CODES, type RoleCode } from '@nexora/contracts';
import { IsEmail, IsIn, MaxLength } from 'class-validator';

export class AddMemberDto {
  @ApiProperty({ example: 'bob@nexora.dev' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ enum: ROLE_CODES, example: 'MEMBER' })
  @IsIn(ROLE_CODES)
  role!: RoleCode;
}

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: ROLE_CODES, example: 'MANAGER' })
  @IsIn(ROLE_CODES)
  role!: RoleCode;
}
