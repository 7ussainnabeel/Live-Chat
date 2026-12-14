import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './decorators/current-user.decorator';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') || 'dev-jwt-secret-change-me',
    });
  }

  async validate(payload: {
    sub: string;
    orgId: string;
    email: string;
    role: string;
    deviceId?: string;
    sessionId?: string;
  }): Promise<AuthUser> {
    if (payload.sessionId) {
      const session = await this.prisma.deviceSession.findUnique({
        where: { id: payload.sessionId },
        include: { device: true },
      });
      if (!session || session.revokedAt || session.device.isRevoked || session.expiresAt < new Date()) {
        throw new UnauthorizedException('Device session has been revoked or expired');
      }
    }
    return {
      userId: payload.sub,
      organizationId: payload.orgId,
      email: payload.email,
      role: payload.role,
      deviceId: payload.deviceId,
      sessionId: payload.sessionId,
    };
  }
}
