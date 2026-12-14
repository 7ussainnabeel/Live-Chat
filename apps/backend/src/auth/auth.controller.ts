import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from './decorators/current-user.decorator';
import { DeviceType } from '@livechat/shared';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(
    @Body()
    body: {
      organizationName: string;
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      deviceName?: string;
      deviceType?: DeviceType;
    },
  ) {
    return this.authService.registerOrganization(body);
  }

  @Post('login')
  login(
    @Body()
    body: {
      email: string;
      password: string;
      organizationSlug?: string;
      deviceName?: string;
      deviceType?: DeviceType;
    },
    @Req() req: Request,
  ) {
    return this.authService.login({
      ...body,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('refresh')
  refresh(@Body() body: { refreshToken: string }, @Req() req: Request) {
    return this.authService.refreshTokens(body.refreshToken, req.ip);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@CurrentUser() user: AuthUser) {
    return this.authService.logout(user.sessionId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getMe(user.userId);
  }
}
