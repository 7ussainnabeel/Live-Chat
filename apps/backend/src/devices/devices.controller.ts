import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { DevicesService } from './devices.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { DeviceType } from '@livechat/shared';

@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @UseGuards(JwtAuthGuard)
  @Post('pairing/create')
  createPairing(@CurrentUser() user: AuthUser) {
    return this.devicesService.createPairingSession(user.userId);
  }

  @Post('pairing/inspect')
  inspectPairing(@Body() body: { token: string }) {
    return this.devicesService.inspectPairingToken(body.token);
  }

  @Post('pairing/confirm')
  confirmPairing(
    @Body()
    body: {
      token: string;
      password: string;
      deviceName: string;
      deviceType: DeviceType;
    },
    @Req() req: Request,
  ) {
    return this.devicesService.confirmPairing({
      rawToken: body.token,
      password: body.password,
      deviceName: body.deviceName,
      deviceType: body.deviceType,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  listDevices(@CurrentUser() user: AuthUser) {
    return this.devicesService.listDevices(user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  renameDevice(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { name: string },
  ) {
    return this.devicesService.renameDevice(user.userId, id, body.name);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/push-token')
  registerPushToken(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { pushToken: string },
  ) {
    return this.devicesService.registerPushToken(user.userId, id, body.pushToken);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  revokeDevice(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.devicesService.revokeDevice(user.organizationId, user.userId, id);
  }
}
