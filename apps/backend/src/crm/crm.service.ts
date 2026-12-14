import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { normalizePhone } from '@livechat/shared';

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listCustomers(
    organizationId: string,
    query: { search?: string; tag?: string; channel?: string; country?: string; page?: number; limit?: number },
  ) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 25));

    const where: Record<string, unknown> = {
      organizationId,
      deletedAt: null,
      mergedIntoId: null,
    };

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.tag) {
      where.tags = { has: query.tag };
    }
    if (query.country) {
      where.country = query.country;
    }
    if (query.channel) {
      where.identities = { some: { channelType: query.channel } };
    }

    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        include: {
          identities: true,
          customFields: true,
          _count: { select: { conversations: true } },
        },
        orderBy: { lastInteractionAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getCustomer(organizationId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, deletedAt: null },
      include: {
        identities: true,
        customFields: true,
        notes: {
          include: { author: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        conversations: {
          orderBy: { lastMessageAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async createCustomer(
    organizationId: string,
    data: {
      name: string;
      email?: string;
      phone?: string;
      country?: string;
      avatarUrl?: string;
      tags?: string[];
      customFields?: Record<string, unknown>;
    },
  ) {
    const normalizedPhone = normalizePhone(data.phone);
    const customer = await this.prisma.customer.create({
      data: {
        organizationId,
        name: data.name,
        email: data.email || null,
        phone: normalizedPhone,
        country: data.country || null,
        avatarUrl: data.avatarUrl || null,
        tags: data.tags || [],
      },
      include: { identities: true, customFields: true },
    });

    if (data.customFields) {
      for (const [key, val] of Object.entries(data.customFields)) {
        await this.prisma.customerCustomField.upsert({
          where: { customerId_fieldKey: { customerId: customer.id, fieldKey: key } },
          create: { customerId: customer.id, fieldKey: key, fieldValue: String(val) },
          update: { fieldValue: String(val) },
        });
      }
    }

    return customer;
  }

  async updateCustomer(
    organizationId: string,
    customerId: string,
    data: Partial<{
      name: string;
      email: string | null;
      phone: string | null;
      country: string | null;
      tags: string[];
      assignedAgentId: string | null;
      departmentId: string | null;
      preferences: Record<string, unknown>;
    }>,
  ) {
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Customer not found');

    const updateData: Record<string, unknown> = { ...data };
    if (data.phone !== undefined) {
      updateData.phone = normalizePhone(data.phone);
    }

    return this.prisma.customer.update({
      where: { id: customerId },
      data: updateData,
      include: { identities: true, customFields: true },
    });
  }

  async addNote(organizationId: string, customerId: string, authorId: string, content: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    return this.prisma.internalNote.create({
      data: { customerId, authorId, content, isPrivate: false },
      include: { author: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  /**
   * Detect potential duplicate customers strictly by verified email or normalized phone.
   * Never matches solely on similar names or profile images.
   */
  async findDuplicates(organizationId: string) {
    const customers = await this.prisma.customer.findMany({
      where: { organizationId, deletedAt: null, mergedIntoId: null },
      select: { id: true, name: true, email: true, phone: true, createdAt: true },
    });

    const byEmail = new Map<string, typeof customers>();
    const byPhone = new Map<string, typeof customers>();

    for (const c of customers) {
      if (c.email) {
        const key = c.email.toLowerCase().trim();
        const list = byEmail.get(key) || [];
        list.push(c);
        byEmail.set(key, list);
      }
      if (c.phone) {
        const key = normalizePhone(c.phone);
        if (key) {
          const list = byPhone.get(key) || [];
          list.push(c);
          byPhone.set(key, list);
        }
      }
    }

    const groups: Array<{ matchType: 'EMAIL' | 'PHONE'; matchValue: string; customers: typeof customers }> = [];
    for (const [email, list] of byEmail.entries()) {
      if (list.length > 1) groups.push({ matchType: 'EMAIL', matchValue: email, customers: list });
    }
    for (const [phone, list] of byPhone.entries()) {
      if (list.length > 1) groups.push({ matchType: 'PHONE', matchValue: phone, customers: list });
    }
    return groups;
  }

  /**
   * Safely merge sourceCustomerId into targetCustomerId within the same organization.
   */
  async mergeCustomers(organizationId: string, actorId: string, sourceCustomerId: string, targetCustomerId: string) {
    if (sourceCustomerId === targetCustomerId) {
      throw new BadRequestException('Cannot merge a customer into itself');
    }

    const [source, target] = await Promise.all([
      this.prisma.customer.findFirst({ where: { id: sourceCustomerId, organizationId, deletedAt: null } }),
      this.prisma.customer.findFirst({ where: { id: targetCustomerId, organizationId, deletedAt: null } }),
    ]);

    if (!source || !target) {
      throw new NotFoundException('Source or target customer not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.customerIdentity.updateMany({
        where: { customerId: source.id },
        data: { customerId: target.id },
      });
      await tx.conversation.updateMany({
        where: { customerId: source.id },
        data: { customerId: target.id },
      });
      await tx.message.updateMany({
        where: { customerId: source.id },
        data: { customerId: target.id },
      });
      await tx.internalNote.updateMany({
        where: { customerId: source.id },
        data: { customerId: target.id },
      });

      const mergedTags = Array.from(new Set([...target.tags, ...source.tags]));
      await tx.customer.update({
        where: { id: target.id },
        data: {
          email: target.email || source.email,
          phone: target.phone || source.phone,
          country: target.country || source.country,
          tags: mergedTags,
        },
      });

      await tx.customer.update({
        where: { id: source.id },
        data: {
          mergedIntoId: target.id,
          deletedAt: new Date(),
        },
      });
    });

    await this.auditService.log({
      organizationId,
      userId: actorId,
      action: 'CUSTOMER_MERGED',
      resourceType: 'Customer',
      resourceId: target.id,
      metadata: { sourceCustomerId, targetCustomerId },
    });

    return this.getCustomer(organizationId, target.id);
  }

  async deleteCustomer(organizationId: string, actorId: string, customerId: string) {
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Customer not found');

    await this.prisma.customer.update({
      where: { id: customerId },
      data: { deletedAt: new Date() },
    });

    await this.auditService.log({
      organizationId,
      userId: actorId,
      action: 'CUSTOMER_DELETED',
      resourceType: 'Customer',
      resourceId: customerId,
    });

    return { ok: true };
  }

  async exportCustomersCsv(organizationId: string): Promise<string> {
    const customers = await this.prisma.customer.findMany({
      where: { organizationId, deletedAt: null, mergedIntoId: null },
      orderBy: { createdAt: 'desc' },
    });
    const escape = (v: string | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = 'id,name,email,phone,country,tags,lastInteractionAt,createdAt';
    const rows = customers.map((c) =>
      [
        escape(c.id),
        escape(c.name),
        escape(c.email),
        escape(c.phone),
        escape(c.country),
        escape(c.tags.join(';')),
        escape(c.lastInteractionAt?.toISOString()),
        escape(c.createdAt.toISOString()),
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }
}
