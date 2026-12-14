import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CrmService } from './crm.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard)
@Controller('customers')
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
    @Query('channel') channel?: string,
    @Query('country') country?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.crmService.listCustomers(user.organizationId, {
      search,
      tag,
      channel,
      country,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('duplicates')
  findDuplicates(@CurrentUser() user: AuthUser) {
    return this.crmService.findDuplicates(user.organizationId);
  }

  @Get('export/csv')
  @Header('Content-Type', 'text/csv')
  exportCsv(@CurrentUser() user: AuthUser) {
    return this.crmService.exportCustomersCsv(user.organizationId);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.crmService.getCustomer(user.organizationId, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      name: string;
      email?: string;
      phone?: string;
      country?: string;
      avatarUrl?: string;
      tags?: string[];
      customFields?: Record<string, unknown>;
    },
  ) {
    return this.crmService.createCustomer(user.organizationId, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.crmService.updateCustomer(user.organizationId, id, body);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { content: string },
  ) {
    return this.crmService.addNote(user.organizationId, id, user.userId, body.content);
  }

  @Post('merge')
  merge(
    @CurrentUser() user: AuthUser,
    @Body() body: { sourceCustomerId: string; targetCustomerId: string },
  ) {
    return this.crmService.mergeCustomers(
      user.organizationId,
      user.userId,
      body.sourceCustomerId,
      body.targetCustomerId,
    );
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.crmService.deleteCustomer(user.organizationId, user.userId, id);
  }
}
