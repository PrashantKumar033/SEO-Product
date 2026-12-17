import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Platform } from './platform.js';
import { connectionSettings, type ConnectionHealth } from './connections.js';
@ApiTags('Super admin connections')
@Controller('api/v1/admin')
export class ConnectionsController {
  constructor(@Inject(Platform) readonly platform: Platform, @Inject('CONNECTION_HEALTH') readonly health: () => Promise<ConnectionHealth>) {}
  @Get('connections') async status(@Req() request: Request) {
    const actor = await this.platform.staffIdentity(request, true);
    return connectionSettings(this.platform, actor, await this.health());
  }
}
