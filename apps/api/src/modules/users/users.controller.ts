import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@nexora/auth';
import type { ActorContext } from '@nexora/contracts';
import { UpdateProfileDto } from './users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user profile and active memberships' })
  async getMe(@CurrentUser() actor: ActorContext) {
    return this.usersService.getMe(actor.userId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update current authenticated user profile' })
  async updateProfile(@CurrentUser() actor: ActorContext, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(actor.userId, dto);
  }
}
